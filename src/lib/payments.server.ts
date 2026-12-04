import { randomBytes } from "crypto";

export type Product = "premium" | "one_time";

export function newAccessCode(prefix: string) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return `${prefix}-${s}`;
}

type SettingsRow = { setting_key: string; setting_value: string | null };
type SettingsReader = {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: string[]) => Promise<{ data: SettingsRow[] | null }>;
    };
  };
};

export async function getPrices(
  admin: unknown,
): Promise<{ premium: number | null; one_time: number }> {
  const client = admin as SettingsReader;
  const { data } = await client
    .from("site_settings")
    .select("setting_key, setting_value")
    .in("setting_key", ["premium_price_ngn", "one_time_price_ngn"]);
  const values = new Map<string, string | null>(
    (data ?? []).map((row) => [row.setting_key, row.setting_value]),
  );
  const premiumValue = Number(values.get("premium_price_ngn"));
  const oneTimeValue = Number(values.get("one_time_price_ngn"));
  return {
    premium:
      values.get("premium_price_ngn") && Number.isFinite(premiumValue) && premiumValue >= 100
        ? premiumValue
        : null,
    one_time:
      values.get("one_time_price_ngn") && Number.isFinite(oneTimeValue) && oneTimeValue >= 100
        ? oneTimeValue
        : 2000,
  };
}

/** Verifies a transaction with Paystack and, if paid, grants access exactly once. */
export async function settlePayment(reference: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: pay } = await supabaseAdmin
    .from("payments")
    .select("id, user_id, product, amount_kobo, currency, status, access_code_id")
    .eq("reference", reference)
    .maybeSingle();
  if (!pay) return { status: "unknown" as const };
  if (pay.status === "success" && pay.access_code_id) {
    return { status: "success" as const, product: pay.product };
  }

  const secret = process.env["PAYSTACK_SECRET_KEY"];
  if (!secret) return { status: "pending" as const };
  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
  const payload = (await res.json().catch(() => null)) as {
    data?: {
      status?: string;
      amount?: number | string;
      currency?: string;
      reference?: string;
    } | null;
  } | null;
  const transaction = payload?.data;
  if (!res.ok || !transaction) return { status: "pending" as const };
  if (transaction.status !== "success") {
    if (transaction.status === "failed" || transaction.status === "abandoned") {
      await supabaseAdmin
        .from("payments")
        .update({ status: transaction.status })
        .eq("id", pay.id)
        .eq("status", "pending");
    }
    return { status: transaction.status === "failed" ? ("failed" as const) : ("pending" as const) };
  }
  const receivedAmount = Number(transaction.amount);
  if (
    !Number.isFinite(receivedAmount) ||
    receivedAmount < Number(pay.amount_kobo) ||
    transaction.currency !== pay.currency ||
    transaction.reference !== reference
  ) {
    return { status: "failed" as const };
  }

  const code = newAccessCode(pay.product === "premium" ? "PRM" : "ONE");
  const { callServerRpc } = await import("./rpc.server");
  const { data: settled, error } = await callServerRpc<
    Array<{ result_status: string; result_product: string | null }>
  >(supabaseAdmin, "settle_payment_success", {
    _reference: reference,
    _code: code,
  });
  if (error || !settled?.length) {
    console.error("[payments] atomic settlement failed", error?.code ?? "no result");
    return { status: "pending" as const };
  }
  const result = settled[0] as { result_status: string; result_product: string | null };
  if (result.result_status !== "success") {
    return {
      status: result.result_status === "failed" ? ("failed" as const) : ("pending" as const),
      product: pay.product,
    };
  }
  return { status: "success" as const, product: pay.product };
}
