import { createFileRoute } from "@tanstack/react-router";

type Body = { conversation_id?: unknown; message?: unknown; regenerate?: unknown };

function json(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/api/ai-chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const {
          SYSTEM_PROMPT,
          loadAiSettings,
          toResponsesInput,
          makeTitle,
          MAX_INPUT_CHARS,
          HISTORY_LIMIT,
        } = await import("@/lib/ai.server");
        const { createClient } = await import("@supabase/supabase-js");

        const authHeader = request.headers.get("authorization") ?? "";
        if (!authHeader.startsWith("Bearer ")) return json(401, "Unauthorized");
        const token = authHeader.slice(7);
        if (token.split(".").length !== 3) return json(401, "Unauthorized");

        const SUPABASE_URL = process.env["SUPABASE_URL"];
        const SUPABASE_PUBLISHABLE_KEY = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return json(500, "Service unavailable");

        const key = SUPABASE_PUBLISHABLE_KEY;
        const anon = createClient(SUPABASE_URL, key, {
          auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
          global: {
            fetch: (input, init) => {
              const headers = new Headers(init?.headers);
              if (headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
              headers.set("apikey", key);
              return fetch(input, { ...init, headers });
            },
          },
        });

        const { data: claimsData, error: claimsError } = await anon.auth.getClaims(token);
        const userId = claimsData?.claims?.sub;
        if (claimsError || !userId) return json(401, "Unauthorized");

        let body: Body;
        try {
          body = (await request.json()) as Body;
        } catch {
          return json(400, "Bad Request");
        }
        const conversationId = String(body.conversation_id ?? "");
        const regenerate = body.regenerate === true;
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!UUID_RE.test(conversationId)) return json(400, "Invalid conversation");
        if (!regenerate && !message) return json(400, "Please enter a question");
        if (message.length > MAX_INPUT_CHARS) return json(400, "Message is too long");

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const { data: profile } = await supabaseAdmin
          .from("profiles")
          .select("id, role, status")
          .eq("id", userId)
          .maybeSingle();
        if (!profile) return json(401, "Unauthorized");
        if (profile.status !== "active")
          return json(403, "Your account is currently suspended. Please contact the administrator.");

        const settings = await loadAiSettings(supabaseAdmin);
        if (!settings.enabled) return json(503, "LEVELUP AI is temporarily unavailable.");

        const { data: conversation } = await supabaseAdmin
          .from("ai_conversations")
          .select("id, user_id, title")
          .eq("id", conversationId)
          .maybeSingle();
        if (!conversation || conversation.user_id !== userId) return json(403, "Forbidden");

        // ---- rate limiting (server-side, per user per day) ----
        const today = new Date().toISOString().slice(0, 10);
        const limit = profile.role === "admin" ? settings.adminDailyLimit : settings.userDailyLimit;
        const { data: usage } = await supabaseAdmin
          .from("ai_usage")
          .select("id, request_count")
          .eq("user_id", userId)
          .eq("usage_date", today)
          .maybeSingle();
        if ((usage?.request_count ?? 0) >= limit) {
          return json(429, "You have reached your daily AI research limit. Please try again later.");
        }
        if (usage) {
          await supabaseAdmin
            .from("ai_usage")
            .update({ request_count: usage.request_count + 1 })
            .eq("id", usage.id);
        } else {
          await supabaseAdmin
            .from("ai_usage")
            .insert({ user_id: userId, usage_date: today, request_count: 1 });
        }

        // ---- conversation context ----
        if (regenerate) {
          const { data: last } = await supabaseAdmin
            .from("ai_messages")
            .select("id, role")
            .eq("conversation_id", conversationId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (last?.role === "assistant") {
            await supabaseAdmin.from("ai_messages").delete().eq("id", last.id);
          }
        } else {
          await supabaseAdmin
            .from("ai_messages")
            .insert({ conversation_id: conversationId, role: "user", content: message });
        }

        const { data: historyDesc } = await supabaseAdmin
          .from("ai_messages")
          .select("role, content")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: false })
          .limit(HISTORY_LIMIT);
        const history = (historyDesc ?? []).slice().reverse();
        if (!history.length) return json(400, "Nothing to answer yet");

        let newTitle: string | null = null;
        if (conversation.title === "New Research" || !conversation.title) {
          const firstUser = history.find((m) => m.role === "user");
          if (firstUser) newTitle = makeTitle(firstUser.content);
        }

        const apiKey = process.env["LOVABLE_API_KEY"] ?? process.env["OPENAI_API_KEY"];
        if (!apiKey) return json(503, "LEVELUP AI is temporarily unavailable. Please try again.");

        let upstream: Response;
        try {
          upstream = await fetch("https://ai.gateway.lovable.dev/v1/responses", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "Lovable-API-Key": apiKey,
              "X-Lovable-AIG-SDK": "fetch",
            },
            body: JSON.stringify({
              model: settings.model,
              instructions: SYSTEM_PROMPT,
              input: toResponsesInput(history),
              stream: true,
              max_output_tokens: settings.maxOutputTokens,
            }),
            signal: request.signal,
          });
        } catch {
          return json(503, "LEVELUP AI is temporarily unavailable. Please try again.");
        }

        if (!upstream.ok || !upstream.body) {
          if (upstream.status === 429) return json(429, "LEVELUP AI is busy. Please try again shortly.");
          console.error("[ai] gateway error", upstream.status, await upstream.text().catch(() => ""));
          return json(503, "LEVELUP AI is temporarily unavailable. Please try again.");
        }

        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        let answer = "";

        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const send = (obj: unknown) => {
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
              } catch {
                /* client disconnected */
              }
            };
            if (newTitle) send({ type: "title", title: newTitle });

            const reader = upstream.body!.getReader();
            let buffer = "";
            try {
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const parts = buffer.split("\n\n");
                buffer = parts.pop() ?? "";
                for (const part of parts) {
                  for (const line of part.split("\n")) {
                    if (!line.startsWith("data:")) continue;
                    const payload = line.slice(5).trim();
                    if (!payload || payload === "[DONE]") continue;
                    try {
                      const evt = JSON.parse(payload) as {
                        type?: string;
                        delta?: string;
                        response?: { output_text?: string };
                      };
                      if (evt.type === "response.output_text.delta" && evt.delta) {
                        answer += evt.delta;
                        send({ type: "delta", text: evt.delta });
                      } else if (evt.type === "response.completed" && !answer) {
                        const text = evt.response?.output_text ?? "";
                        if (text) {
                          answer = text;
                          send({ type: "delta", text });
                        }
                      }
                    } catch {
                      /* ignore malformed frame */
                    }
                  }
                }
              }
            } catch {
              /* client aborted or upstream dropped — persist what we have */
            }

            if (answer.trim()) {
              await supabaseAdmin
                .from("ai_messages")
                .insert({ conversation_id: conversationId, role: "assistant", content: answer });
              await supabaseAdmin
                .from("ai_conversations")
                .update({
                  updated_at: new Date().toISOString(),
                  ...(newTitle ? { title: newTitle } : {}),
                })
                .eq("id", conversationId);
              send({ type: "done" });
            } else {
              send({
                type: "error",
                message: "LEVELUP AI is temporarily unavailable. Please try again.",
              });
            }
            try {
              controller.close();
            } catch {
              /* already closed */
            }
          },
          cancel() {
            /* nothing to clean up; persistence happens in start() */
          },
        });

        return new Response(stream, {
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
          },
        });
      },
    },
  },
});
