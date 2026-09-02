import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const SYSTEM_PROMPT = `You are LEVELUP AI Research Assistant, an educational and research-focused AI assistant. Help users understand concepts, explore research topics, brainstorm ideas, summarize information they provide, explain difficult concepts clearly, and support learning. Be accurate and transparent about uncertainty. Never invent citations, studies, books, authors, statistics or quotations. When users request academic references, distinguish between verified information and suggestions that require verification. Encourage users to verify important academic claims using reliable primary or authoritative sources.`;

const USER_DAILY_LIMIT = 20;
const ADMIN_DAILY_LIMIT = 200;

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

export const researchChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { conversationId: string; message: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, requireActiveProfile, HttpError } = await import("./guards.server");
    assertUuid(data.conversationId, "conversation id");
    const message = (data.message ?? "").trim();
    if (!message) throw new HttpError(400, "Please enter a question");
    if (message.length > 6000) throw new HttpError(400, "Message is too long");

    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // conversation ownership
    const { data: conversation } = await supabaseAdmin
      .from("ai_conversations")
      .select("id, user_id, title")
      .eq("id", data.conversationId)
      .maybeSingle();
    if (!conversation || conversation.user_id !== context.userId) {
      throw new HttpError(403, "Forbidden");
    }

    // rate limiting
    const today = new Date().toISOString().slice(0, 10);
    const limit = profile.role === "admin" ? ADMIN_DAILY_LIMIT : USER_DAILY_LIMIT;
    const { data: usage } = await supabaseAdmin
      .from("ai_usage")
      .select("id, request_count")
      .eq("user_id", context.userId)
      .eq("usage_date", today)
      .maybeSingle();
    if ((usage?.request_count ?? 0) >= limit) {
      throw new HttpError(429, "Daily research limit reached. Please try again later.");
    }
    if (usage) {
      await supabaseAdmin
        .from("ai_usage")
        .update({ request_count: usage.request_count + 1 })
        .eq("id", usage.id);
    } else {
      await supabaseAdmin
        .from("ai_usage")
        .insert({ user_id: context.userId, usage_date: today, request_count: 1 });
    }

    const { data: history } = await supabaseAdmin
      .from("ai_messages")
      .select("role, content")
      .eq("conversation_id", data.conversationId)
      .order("created_at")
      .limit(30);

    await supabaseAdmin
      .from("ai_messages")
      .insert({ conversation_id: data.conversationId, role: "user", content: message });

    const payload = {
      model: "google/gemini-3.7-flash",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...(history ?? []).map((m: { role: string; content: string }) => ({
          role: m.role,
          content: m.content,
        })),
        { role: "user", content: message },
      ],
    };

    let reply = "";
    try {
      const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env["LOVABLE_API_KEY"]}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("gateway error");
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      reply = json.choices?.[0]?.message?.content ?? "";
    } catch {
      throw new HttpError(503, "LEVELUP AI is temporarily unavailable. Please try again.");
    }
    if (!reply) {
      throw new HttpError(503, "LEVELUP AI is temporarily unavailable. Please try again.");
    }

    await supabaseAdmin
      .from("ai_messages")
      .insert({ conversation_id: data.conversationId, role: "assistant", content: reply });

    let title = conversation.title as string;
    if (!history?.length) {
      title = message.replace(/\s+/g, " ").slice(0, 48);
      if (message.length > 48) title += "...";
    }
    await supabaseAdmin
      .from("ai_conversations")
      .update({ updated_at: new Date().toISOString(), title })
      .eq("id", data.conversationId);

    return { reply, title };
  });
