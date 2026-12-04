import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Provider abstraction for AI media generation.
 * Only capabilities the configured provider really supports are exposed —
 * the UI reads these values so it can never offer an unsupported option.
 */
export const IMAGE_PROVIDER = "vercel-ai-gateway";
export const IMAGE_MODEL = process.env["IMAGE_MODEL"] ?? "openai/gpt-image-2.6-flare";
export const VIDEO_PROVIDER = process.env["VIDEO_PROVIDER"] ?? "lovable-gateway";
export const VIDEO_MODEL = process.env["VIDEO_MODEL"] ?? "google/gemini-omni-1.1-flash";

/** Output sizes used for supported library image aspect ratios. */
export const IMAGE_SIZES: Record<string, `${number}x${number}`> = {
  "1:1": "1024x1024",
  "16:9": "1536x1024",
  "9:16": "1024x1536",
};
export const IMAGE_QUALITIES = ["low", "medium", "high"] as const;

/** One provider job produces 3-10s; extension hops append 3-10s, ~40s cumulative. */
export const VIDEO_SEGMENT_MAX_SECONDS = 8;
export const VIDEO_PROVIDER_MAX_SECONDS = 40;
export const VIDEO_RESOLUTIONS = ["360p", "720p", "1080p"] as const;
export const VIDEO_ASPECT_RATIOS = ["16:9", "9:16"] as const;

export type MediaSettings = {
  imageEnabled: boolean;
  imageDailyLimit: number;
  imageMaxPerRequest: number;
  imageMaxQuality: string;
  imageDownload: string;
  videoEnabled: boolean;
  videoDailyLimit: number;
  videoMaxDurationSeconds: number;
  videoMaxConcurrent: number;
  videoMaxQuality: string;
  videoDownload: string;
};

function num(v: string | null | undefined, fallback: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export async function loadMediaSettings(supabase: SupabaseClient): Promise<MediaSettings> {
  const { data } = await supabase.from("site_settings").select("setting_key, setting_value");
  const map = new Map(
    (data ?? []).map((r: { setting_key: string; setting_value: string | null }) => [
      r.setting_key,
      r.setting_value,
    ]),
  );
  return {
    imageEnabled: (map.get("ai_image_enabled") ?? "true") !== "false",
    imageDailyLimit: num(map.get("ai_image_daily_limit"), 10),
    imageMaxPerRequest: Math.min(4, num(map.get("ai_image_max_per_request"), 2)),
    imageMaxQuality: map.get("ai_image_max_quality") ?? "high",
    imageDownload: map.get("ai_image_download") ?? "all_users",
    videoEnabled: (map.get("ai_video_enabled") ?? "true") !== "false",
    videoDailyLimit: num(map.get("ai_video_daily_limit"), 3),
    videoMaxDurationSeconds: Math.min(
      VIDEO_PROVIDER_MAX_SECONDS,
      num(map.get("ai_video_max_duration_seconds"), 40),
    ),
    videoMaxConcurrent: num(map.get("ai_video_max_concurrent"), 1),
    videoMaxQuality: map.get("ai_video_max_quality") ?? "720p",
    videoDownload: map.get("ai_video_download") ?? "all_users",
  };
}

/** Counts a user's generations of one kind for today (cost control). */
export async function countToday(
  admin: SupabaseClient,
  userId: string,
  kind: "image" | "video",
): Promise<number> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count } = await admin
    .from("ai_media_generations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", kind)
    .gte("created_at", since.toISOString());
  return count ?? 0;
}

export function canDownload(setting: string, role: string): boolean {
  if (setting === "disabled") return false;
  if (setting === "admin_only") return role === "admin";
  return true;
}

/** Splits a requested duration into provider-sized segments (first + extensions). */
export function planSegmentDurations(totalSeconds: number): number[] {
  const total = Math.min(VIDEO_PROVIDER_MAX_SECONDS, Math.max(3, Math.round(totalSeconds)));
  const segments: number[] = [];
  let remaining = total;
  while (remaining > 0) {
    const take = Math.min(VIDEO_SEGMENT_MAX_SECONDS, remaining);
    segments.push(take < 3 ? 3 : take);
    remaining -= take;
  }
  return segments;
}

export function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export const GATEWAY = "https://ai.gateway.lovable.dev";

export function gatewayKey(): string | null {
  return process.env["LOVABLE_API_KEY"] ?? process.env["OPENAI_API_KEY"] ?? null;
}
