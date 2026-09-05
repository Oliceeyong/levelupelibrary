import type { SupabaseClient } from "@supabase/supabase-js";
import { GATEWAY, gatewayKey } from "@/lib/media.server";

export type ModerationVerdict = {
  flagged: boolean;
  severity: "low" | "medium" | "high" | "critical";
  categories: string[];
  detector: "rules" | "ai" | "rules+ai";
};

const SEVERITY_ORDER = ["low", "medium", "high", "critical"] as const;

function maxSeverity(a: ModerationVerdict["severity"], b: ModerationVerdict["severity"]) {
  return SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b;
}

/** Keyword / pattern rules managed by admins in moderation_rules. */
async function runRules(
  supabase: SupabaseClient,
  text: string,
): Promise<{ categories: string[]; severity: ModerationVerdict["severity"] }> {
  const { data } = await supabase
    .from("moderation_rules")
    .select("pattern, category, severity")
    .eq("is_enabled", true);

  const lower = text.toLowerCase();
  const categories = new Set<string>();
  let severity: ModerationVerdict["severity"] = "low";

  for (const rule of (data ?? []) as Array<{
    pattern: string;
    category: string;
    severity: ModerationVerdict["severity"];
  }>) {
    const pattern = rule.pattern.trim().toLowerCase();
    if (!pattern) continue;
    if (lower.includes(pattern)) {
      categories.add(rule.category);
      severity = maxSeverity(severity, rule.severity);
    }
  }
  return { categories: [...categories], severity };
}

const AI_SYSTEM = `You are a safety classifier for a research community platform.
Classify the user text for SERIOUS platform violations only:
violence_threat, terrorism, child_exploitation, trafficking, fraud, malware, weapons, other_serious.
Ordinary debate, criticism, profanity or adult-but-legal talk is NOT a violation.
Reply with strict JSON only: {"flagged":boolean,"categories":string[],"severity":"low"|"medium"|"high"|"critical"}`;

async function runAi(
  text: string,
): Promise<{ categories: string[]; severity: ModerationVerdict["severity"] } | null> {
  const key = gatewayKey();
  if (!key) return null;
  try {
    const res = await fetch(`${GATEWAY}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: "google/gemini-3-flash",
        messages: [
          { role: "system", content: AI_SYSTEM },
          { role: "user", content: text.slice(0, 4000) },
        ],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = json.choices?.[0]?.message?.content ?? "";
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as {
      flagged?: boolean;
      categories?: string[];
      severity?: ModerationVerdict["severity"];
    };
    if (!parsed.flagged) return null;
    return {
      categories: Array.isArray(parsed.categories) ? parsed.categories.slice(0, 6) : ["other_serious"],
      severity: parsed.severity ?? "high",
    };
  } catch {
    return null;
  }
}

async function settingEnabled(supabase: SupabaseClient, key: string, fallback = true) {
  const { data } = await supabase
    .from("site_settings")
    .select("setting_value")
    .eq("setting_key", key)
    .maybeSingle();
  const value = (data as { setting_value?: string | null } | null)?.setting_value;
  if (value == null) return fallback;
  return value === "true";
}

/**
 * Scans a message. Content is inspected server-side for serious safety
 * violations only; nothing is exposed to other users. A flagged excerpt is
 * preserved for authorised admin review.
 */
export async function moderateAndAlert(opts: {
  supabase: SupabaseClient;
  admin: SupabaseClient;
  text: string;
  userId: string;
  sourceType: "dm_message" | "community_message" | "forum_post" | "forum_reply";
  sourceId: string;
}): Promise<ModerationVerdict> {
  const { supabase, admin, text, userId, sourceType, sourceId } = opts;
  const none: ModerationVerdict = {
    flagged: false,
    severity: "low",
    categories: [],
    detector: "rules",
  };
  if (!text.trim()) return none;
  if (!(await settingEnabled(admin, "moderation_enabled"))) return none;

  const rules = await runRules(admin, text);
  const aiEnabled = await settingEnabled(admin, "moderation_ai_enabled");
  const ai = aiEnabled ? await runAi(text) : null;

  const categories = [...new Set([...rules.categories, ...(ai?.categories ?? [])])];
  if (categories.length === 0) return none;

  const severity = maxSeverity(rules.categories.length ? rules.severity : "low", ai?.severity ?? "low");
  const detector: ModerationVerdict["detector"] =
    rules.categories.length && ai ? "rules+ai" : ai ? "ai" : "rules";

  await admin.from("moderation_alerts").insert({
    source_type: sourceType,
    source_id: sourceId,
    user_id: userId,
    severity,
    categories,
    detector,
    excerpt: text.slice(0, 2000),
  });

  // Notify every admin so serious violations are seen quickly.
  const { data: admins } = await admin.from("profiles").select("id").eq("role", "admin");
  const rows = (admins ?? []).map((a: { id: string }) => ({
    user_id: a.id,
    title: "Moderation alert",
    message: `A ${severity} severity message was flagged (${categories.join(", ")}).`,
    type: "moderation",
  }));
  if (rows.length) await admin.from("notifications").insert(rows);

  void supabase;
  return { flagged: true, severity, categories, detector };
}
