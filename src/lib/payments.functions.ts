import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getMembership = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getPrices } = await import("./payments.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const prices = await getPrices(supabaseAdmin);
    const { data: codes } = await context.supabase
      .from("access_codes")
      .select("id, code, kind, status, created_at, used_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    const { data: payments } = await context.supabase
      .from("payments")
      .select("id, reference, product, amount_kobo, status, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(20);
    return { prices, codes: codes ?? [], payments: payments ?? [] };
  });

export const startPaystackCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { product: "premium" | "one_time"; origin: string }) => {
    if (input.product !== "premium" && input.product !== "one_time") throw new Error("Invalid product");
    const u = new URL(input.origin);
    return { product: input.product, origin: u.origin };
  })
  .handler(async ({ data, context }) => {
    const { requireActiveProfile, HttpError } = await import("./guards.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { getPrices } = await import("./payments.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const prices = await getPrices(supabaseAdmin);
    const amountKobo = Math.round(prices[data.product] * 100);
    const reference = `LVL-${crypto.randomUUID()}`;

    const { error } = await supabaseAdmin.from("payments").insert({
      user_id: context.userId,
      reference,
      product: data.product,
      amount_kobo: amountKobo,
    });
    if (error) throw new HttpError(500, "Could not start payment");

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env["PAYSTACK_SECRET_KEY"]}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: profile.email,
        amount: amountKobo,
        currency: "NGN",
        reference,
        callback_url: `${data.origin}/membership?reference=${reference}`,
        metadata: { user_id: context.userId, product: data.product },
      }),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.data?.authorization_url) {
      console.error("Paystack init failed", json?.message);
      throw new HttpError(502, "Payment service is unavailable right now");
    }
    return { url: json.data.authorization_url as string };
  });

export const verifyPaystackPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { reference: string }) => {
    if (!/^LVL-[0-9a-f-]{36}$/.test(input.reference)) throw new Error("Invalid reference");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { data: own } = await context.supabase
      .from("payments")
      .select("id")
      .eq("reference", data.reference)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!own) return { status: "unknown" as const };
    const { settlePayment } = await import("./payments.server");
    return settlePayment(data.reference);
  });

/** Admin: payments, codes, prices. */
export const adminPaymentsOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    const { getPrices } = await import("./payments.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [prices, payments, codes] = await Promise.all([
      getPrices(supabaseAdmin),
      supabaseAdmin
        .from("payments")
        .select("id, reference, product, amount_kobo, status, created_at, profiles:user_id(full_name, email)")
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("access_codes")
        .select("id, code, kind, status, source, created_at, used_at, user_id")
        .order("created_at", { ascending: false })
        .limit(300),
    ]);
    const ids = [...new Set((codes.data ?? []).map((c) => c.user_id).filter(Boolean))] as string[];
    const { data: people } = ids.length
      ? await supabaseAdmin.from("profiles").select("id, full_name, email").in("id", ids)
      : { data: [] };
    const byId = new Map((people ?? []).map((p) => [p.id, p]));
    return {
      prices,
      payments: payments.data ?? [],
      codes: (codes.data ?? []).map((c) => ({ ...c, owner: c.user_id ? byId.get(c.user_id) ?? null : null })),
    };
  });

export const adminSetPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { premium: number; one_time: number }) => {
    for (const v of [input.premium, input.one_time])
      if (!Number.isFinite(v) || v < 100 || v > 10_000_000) throw new Error("Invalid price");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("site_settings").upsert(
      [
        { setting_key: "premium_price_ngn", setting_value: String(Math.round(data.premium)) },
        { setting_key: "one_time_price_ngn", setting_value: String(Math.round(data.one_time)) },
      ],
      { onConflict: "setting_key" },
    );
    return { ok: true };
  });

export const adminGrantCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { email: string; kind: "premium" | "lifetime" | "one_time" }) => {
    if (!["premium", "lifetime", "one_time"].includes(input.kind)) throw new Error("Invalid kind");
    return { email: input.email.trim().toLowerCase(), kind: input.kind };
  })
  .handler(async ({ data, context }) => {
    const { requireAdmin, HttpError } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    const { newAccessCode } = await import("./payments.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: user } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("email", data.email)
      .maybeSingle();
    if (!user) throw new HttpError(404, "No member with that email");
    const prefix = data.kind === "premium" ? "PRM" : data.kind === "lifetime" ? "LIF" : "ONE";
    const code = newAccessCode(prefix);
    await supabaseAdmin
      .from("access_codes")
      .insert({ code, kind: data.kind, user_id: user.id, source: "admin", created_by: context.userId });
    await supabaseAdmin.from("notifications").insert({
      user_id: user.id,
      title: "Access granted",
      message: `An administrator gave you a ${data.kind.replace("_", "-")} access code: ${code}.`,
      type: "payment",
    });
    await supabaseAdmin.from("admin_audit_logs").insert({
      admin_id: context.userId,
      action: "access_code_granted",
      target_type: "profile",
      target_id: user.id,
      metadata: { kind: data.kind },
    });
    return { code };
  });

export const adminSetCodeStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; status: "active" | "revoked" }) => input)
  .handler(async ({ data, context }) => {
    const { requireAdmin, assertUuid } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    assertUuid(data.id);
    if (data.status !== "active" && data.status !== "revoked") throw new Error("Invalid status");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("access_codes").update({ status: data.status }).eq("id", data.id);
    await supabaseAdmin.from("admin_audit_logs").insert({
      admin_id: context.userId,
      action: `access_code_${data.status}`,
      target_type: "access_code",
      target_id: data.id,
      metadata: {},
    });
    return { ok: true };
  });
