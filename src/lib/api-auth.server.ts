import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function json(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export type ApiCaller = {
  userId: string;
  role: string;
  status: string;
  admin: SupabaseClient;
};

/**
 * Validates the request bearer token against Supabase Auth and loads the
 * caller's profile. Never trusts anything sent by the browser.
 */
export async function authenticate(request: Request): Promise<ApiCaller | Response> {
  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(401, "Unauthorized");
  const token = authHeader.slice(7);
  if (token.split(".").length !== 3) return json(401, "Unauthorized");

  const SUPABASE_URL = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!SUPABASE_URL || !key) return json(500, "Service unavailable");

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

  const { data: claimsData, error } = await anon.auth.getClaims(token);
  const userId = claimsData?.claims?.sub as string | undefined;
  if (error || !userId) return json(401, "Unauthorized");

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("id, role, status")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) return json(401, "Unauthorized");
  if (profile.status !== "active")
    return json(403, "Your account is currently suspended. Please contact the administrator.");

  return {
    userId,
    role: profile.role as string,
    status: profile.status as string,
    admin: supabaseAdmin as unknown as SupabaseClient,
  };
}

export async function assertOwnedConversation(
  admin: SupabaseClient,
  conversationId: string,
  userId: string,
) {
  const { data } = await admin
    .from("ai_conversations")
    .select("id, user_id")
    .eq("id", conversationId)
    .maybeSingle();
  return Boolean(data && data.user_id === userId);
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
