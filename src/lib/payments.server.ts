import { randomBytes } from "crypto";

export type Product = "premium" | "one_time";

export function newAccessCode(prefix: string) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return `${prefix}-${s}`;
}

export async function getPrices(admin: any) {
  const { data } = await admin
    .from("site_settings")
    .select("setting_key, setting_value")
    .in("setting_key", ["premium_price_ngn", "one_time_price_ngn"]);
  const m = new Map<string, number>(
    (data ?? []).map((r: any) => [r.setting_key, Number(r.setting_value)]),
  );
  return { premium: m.get("premium_price_ngn") || 75000, one_time: m.get("one_time_price_ngn") || 2000 };
}

/** Verifies a transaction with Paystack and, if paid, grants access exactly once. */
export async function settlePayment(reference: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: pay } = await supabaseAdmin
    .from("payments")
    .select("*")
    .eq("reference", reference)
    .maybeSingle();
  if (!pay) return { status: "unknown" as const };
  if (pay.status === "success") return { status: "success" as const, product: pay.product };

  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${process.env["PAYSTACK_SECRET_KEY"]}` } },
  );
  const json: any = await res.json().catch(() => null);
  const tx = json?.data;
  if (!res.ok || !tx) return { status: "pending" as const };
  if (tx.status !== "success") {
    if (tx.status === "failed" || tx.status === "abandoned")
      await supabaseAdmin.from("payments").update({ status: tx.status }).eq("id", pay.id).eq("status", "pending");
    return { status: tx.status === "failed" ? ("failed" as const) : ("pending" as const) };
  }
  if (Number(tx.amount) < Number(pay.amount_kobo) || tx.currency !== pay.currency)
    return { status: "failed" as const };

  // Claim the row atomically so webhook + callback can't both grant.
  const { data: claimed } = await supabaseAdmin
    .from("payments")
    .update({ status: "success", paid_at: new Date().toISOString() })
    .eq("id", pay.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed?.length) return { status: "success" as const, product: pay.product };

  const kind = pay.product === "premium" ? "premium" : "one_time";
  const code = newAccessCode(kind === "premium" ? "PRM" : "ONE");
  const { data: codeRow } = await supabaseAdmin
    .from("access_codes")
    .insert({ code, kind, user_id: pay.user_id, source: "paystack" })
    .select("id")
    .single();
  await supabaseAdmin.from("payments").update({ access_code_id: codeRow?.id ?? null }).eq("id", pay.id);
  await supabaseAdmin.from("notifications").insert({
    user_id: pay.user_id,
    title: "Payment successful",
    message:
      kind === "premium"
        ? `You are now a Premium User. Your Premium Code is ${code}.`
        : `Your One-Time Access Code is ${code}. It allows one download.`,
    type: "payment",
  });
  return { status: "success" as const, product: pay.product };
}
