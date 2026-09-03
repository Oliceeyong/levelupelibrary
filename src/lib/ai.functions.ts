import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("ai_conversations")
      .select("id, title, updated_at")
      .eq("user_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(50);
    return data ?? [];
  });

export const createConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("ai_conversations")
      .insert({ user_id: context.userId })
      .select("id, title")
      .maybeSingle();
    if (error || !data) throw new Error("Could not start a new research session");
    return data;
  });

export const getConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { conversationId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid } = await import("./guards.server");
    assertUuid(data.conversationId, "conversation id");
    const { data: conversation } = await context.supabase
      .from("ai_conversations")
      .select("id, title")
      .eq("id", data.conversationId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!conversation) throw new Error("Conversation not found");
    const { data: messages } = await context.supabase
      .from("ai_messages")
      .select("id, role, content, created_at")
      .eq("conversation_id", data.conversationId)
      .order("created_at");
    return { conversation, messages: (messages ?? []).filter((m) => m.role !== "system") };
  });

export const renameConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { conversationId: string; title: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, HttpError } = await import("./guards.server");
    assertUuid(data.conversationId, "conversation id");
    const title = (data.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!title) throw new HttpError(400, "Please enter a title");
    const { error } = await context.supabase
      .from("ai_conversations")
      .update({ title })
      .eq("id", data.conversationId)
      .eq("user_id", context.userId);
    if (error) throw new HttpError(400, "Could not rename this conversation");
    return { title };
  });

export const deleteConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { conversationId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, HttpError } = await import("./guards.server");
    assertUuid(data.conversationId, "conversation id");
    const { error } = await context.supabase
      .from("ai_conversations")
      .delete()
      .eq("id", data.conversationId)
      .eq("user_id", context.userId);
    if (error) throw new HttpError(400, "Could not delete this conversation");
    return { ok: true };
  });

/** Public-to-members view of the AI configuration (never exposes secrets). */
export const getAiStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadAiSettings } = await import("./ai.server");
    const { requireActiveProfile } = await import("./guards.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const settings = await loadAiSettings(context.supabase);
    const today = new Date().toISOString().slice(0, 10);
    const { data: usage } = await context.supabase
      .from("ai_usage")
      .select("request_count")
      .eq("user_id", context.userId)
      .eq("usage_date", today)
      .maybeSingle();
    const limit = profile.role === "admin" ? settings.adminDailyLimit : settings.userDailyLimit;
    return {
      enabled: settings.enabled,
      used: usage?.request_count ?? 0,
      limit,
    };
  });

/* ------------------------------ admin ------------------------------ */

export const adminGetAiSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("./guards.server");
    const { loadAiSettings } = await import("./ai.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await requireAdmin(context.supabase as any, context.userId);
    return loadAiSettings(context.supabase);
  });

export const adminUpdateAiSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      enabled: boolean;
      model: string;
      userDailyLimit: number;
      adminDailyLimit: number;
      maxOutputTokens: number;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, logAudit, HttpError } = await import("./guards.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = await requireAdmin(context.supabase as any, context.userId);
    const model = (data.model ?? "").trim();
    if (!model || model.length > 60) throw new HttpError(400, "Invalid model id");
    const clamp = (n: number, max: number) =>
      Math.max(1, Math.min(max, Math.floor(Number(n) || 1)));

    const rows = [
      { setting_key: "ai_assistant_enabled", setting_value: data.enabled ? "true" : "false" },
      { setting_key: "ai_model", setting_value: model },
      { setting_key: "ai_user_daily_limit", setting_value: String(clamp(data.userDailyLimit, 500)) },
      { setting_key: "ai_admin_daily_limit", setting_value: String(clamp(data.adminDailyLimit, 5000)) },
      { setting_key: "ai_max_output_tokens", setting_value: String(clamp(data.maxOutputTokens, 8000)) },
    ];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (const row of rows) {
      await supabaseAdmin
        .from("site_settings")
        .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "setting_key" });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await logAudit(supabaseAdmin as any, admin.id, "ai_settings_update", "site_settings", null, {
      model,
      enabled: data.enabled,
    });
    return { ok: true };
  });

export const adminAiAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("./guards.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await requireAdmin(context.supabase as any, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ai_usage")
      .select("user_id, usage_date, request_count");
    const rows = (data ?? []) as { user_id: string; usage_date: string; request_count: number }[];

    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const totals = rows.reduce((sum, r) => sum + r.request_count, 0);
    const todayTotal = rows
      .filter((r) => r.usage_date === today)
      .reduce((s, r) => s + r.request_count, 0);
    const monthTotal = rows
      .filter((r) => r.usage_date.startsWith(month))
      .reduce((s, r) => s + r.request_count, 0);
    const users = new Set(rows.filter((r) => r.request_count > 0).map((r) => r.user_id));
    const byDay = new Map<string, number>();
    for (const r of rows) byDay.set(r.usage_date, (byDay.get(r.usage_date) ?? 0) + r.request_count);
    let busiestDay: string | null = null;
    let busiestCount = 0;
    for (const [day, count] of byDay) {
      if (count > busiestCount) {
        busiestDay = day;
        busiestCount = count;
      }
    }
    return {
      total: totals,
      today: todayTotal,
      month: monthTotal,
      activeUsers: users.size,
      averagePerUser: users.size ? Math.round((totals / users.size) * 10) / 10 : 0,
      busiestDay,
      busiestCount,
    };
  });
