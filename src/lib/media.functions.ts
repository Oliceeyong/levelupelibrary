import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type MediaItem = {
  id: string;
  kind: "image" | "video";
  prompt: string;
  status: string;
  aspect_ratio: string | null;
  quality: string | null;
  duration_seconds: number | null;
  conversation_id: string | null;
  created_at: string;
  url: string | null;
  canDownload: boolean;
};

/** Capabilities the configured providers really support — the UI renders only these. */
export const getMediaCapabilities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadMediaSettings, IMAGE_SIZES, IMAGE_QUALITIES, VIDEO_RESOLUTIONS, VIDEO_ASPECT_RATIOS, VIDEO_PROVIDER_MAX_SECONDS } =
      await import("./media.server");
    const { requireActiveProfile } = await import("./guards.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const settings = await loadMediaSettings(context.supabase);
    const maxQIndex = IMAGE_QUALITIES.indexOf(
      settings.imageMaxQuality as (typeof IMAGE_QUALITIES)[number],
    );
    return {
      image: {
        enabled: settings.imageEnabled,
        aspectRatios: Object.keys(IMAGE_SIZES),
        qualities: IMAGE_QUALITIES.slice(0, (maxQIndex < 0 ? 2 : maxQIndex) + 1),
        maxPerRequest: settings.imageMaxPerRequest,
        dailyLimit: settings.imageDailyLimit,
      },
      video: {
        enabled: settings.videoEnabled,
        aspectRatios: [...VIDEO_ASPECT_RATIOS],
        resolutions: VIDEO_RESOLUTIONS.slice(
          0,
          VIDEO_RESOLUTIONS.indexOf(settings.videoMaxQuality as (typeof VIDEO_RESOLUTIONS)[number]) +
            1 || VIDEO_RESOLUTIONS.length,
        ),
        maxDurationSeconds: Math.min(
          settings.videoMaxDurationSeconds,
          VIDEO_PROVIDER_MAX_SECONDS,
        ),
        providerMaxSeconds: VIDEO_PROVIDER_MAX_SECONDS,
        dailyLimit: settings.videoDailyLimit,
        maxConcurrent: settings.videoMaxConcurrent,
      },
      role: profile.role,
    };
  });

type MediaRow = {
  id: string;
  kind: string;
  prompt: string;
  status: string;
  aspect_ratio: string | null;
  quality: string | null;
  duration_seconds: number | null;
  conversation_id: string | null;
  created_at: string;
  storage_bucket: string | null;
  storage_path: string | null;
};

async function toItem(
  admin: { storage: { from: (b: string) => { createSignedUrl: (p: string, e: number) => Promise<{ data: { signedUrl: string } | null }> } } },
  row: MediaRow,
  canDownload: (kind: string) => boolean,
): Promise<MediaItem> {
  let url: string | null = null;
  if (row.storage_bucket && row.storage_path) {
    const { data } = await admin.storage
      .from(row.storage_bucket)
      .createSignedUrl(row.storage_path, 3600);
    url = data?.signedUrl ?? null;
  }
  return {
    id: row.id,
    kind: row.kind as "image" | "video",
    prompt: row.prompt,
    status: row.status,
    aspect_ratio: row.aspect_ratio ?? null,
    quality: row.quality ?? null,
    duration_seconds: row.duration_seconds ?? null,
    conversation_id: row.conversation_id ?? null,
    created_at: row.created_at,
    url,
    canDownload: canDownload(row.kind),
  };
}


/** Fetches the caller's own generations by id, with fresh signed URLs. */
export const getMediaByIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ids: string[] }) => input)
  .handler(async ({ data, context }) => {
    const ids = (data.ids ?? []).slice(0, 24).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return [] as MediaItem[];
    const { requireActiveProfile } = await import("./guards.server");
    const { loadMediaSettings, canDownload } = await import("./media.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const settings = await loadMediaSettings(supabaseAdmin);
    const { data: rows } = await supabaseAdmin
      .from("ai_media_generations")
      .select("*")
      .in("id", ids)
      .eq("user_id", context.userId);
    const allow = (kind: string) =>
      canDownload(kind === "image" ? settings.imageDownload : settings.videoDownload, profile.role);
    return Promise.all(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (rows ?? []).map((row: any) => toItem(supabaseAdmin as any, row, allow)),
    );
  });

/** "My AI Creations" gallery. */
export const listMyCreations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { kind?: "all" | "image" | "video"; status?: string }) => input)
  .handler(async ({ data, context }) => {
    const { requireActiveProfile } = await import("./guards.server");
    const { loadMediaSettings, canDownload } = await import("./media.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const settings = await loadMediaSettings(supabaseAdmin);
    let query = supabaseAdmin
      .from("ai_media_generations")
      .select("*")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(60);
    if (data.kind && data.kind !== "all") query = query.eq("kind", data.kind);
    if (data.status && data.status !== "all") query = query.eq("status", data.status);
    const { data: rows } = await query;
    const allow = (kind: string) =>
      canDownload(kind === "image" ? settings.imageDownload : settings.videoDownload, profile.role);
    return Promise.all(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (rows ?? []).map((row: any) => toItem(supabaseAdmin as any, row, allow)),
    );
  });

/** Active/recent video jobs for the caller, used for queue display. */
export const listMyVideoJobs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("video_generation_jobs")
      .select(
        "id, prompt, status, progress, scene_count, requested_duration_seconds, actual_duration_seconds, error_message, conversation_id, created_at",
      )
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(10);
    return data ?? [];
  });

export const cancelVideoJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { jobId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, HttpError } = await import("./guards.server");
    assertUuid(data.jobId, "job id");
    const { error } = await context.supabase
      .from("video_generation_jobs")
      .update({ status: "cancelled" })
      .eq("id", data.jobId)
      .eq("user_id", context.userId)
      .in("status", ["queued", "planning", "generating", "processing", "stitching"]);
    if (error) throw new HttpError(400, "Could not cancel this video job");
    return { ok: true };
  });

/* ------------------------------ admin ------------------------------ */

export const adminGetMediaSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("./guards.server");
    const { loadMediaSettings } = await import("./media.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await requireAdmin(context.supabase as any, context.userId);
    return loadMediaSettings(context.supabase);
  });

export const adminUpdateMediaSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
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
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, logAudit } = await import("./guards.server");
    const { VIDEO_PROVIDER_MAX_SECONDS } = await import("./media.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = await requireAdmin(context.supabase as any, context.userId);
    const clamp = (n: number, min: number, max: number) =>
      Math.max(min, Math.min(max, Math.floor(Number(n) || min)));
    const download = (v: string) =>
      ["all_users", "admin_only", "disabled"].includes(v) ? v : "all_users";

    const rows = [
      { setting_key: "ai_image_enabled", setting_value: data.imageEnabled ? "true" : "false" },
      { setting_key: "ai_image_daily_limit", setting_value: String(clamp(data.imageDailyLimit, 1, 200)) },
      {
        setting_key: "ai_image_max_per_request",
        setting_value: String(clamp(data.imageMaxPerRequest, 1, 4)),
      },
      {
        setting_key: "ai_image_max_quality",
        setting_value: ["low", "medium", "high"].includes(data.imageMaxQuality)
          ? data.imageMaxQuality
          : "high",
      },
      { setting_key: "ai_image_download", setting_value: download(data.imageDownload) },
      { setting_key: "ai_video_enabled", setting_value: data.videoEnabled ? "true" : "false" },
      { setting_key: "ai_video_daily_limit", setting_value: String(clamp(data.videoDailyLimit, 1, 50)) },
      {
        setting_key: "ai_video_max_duration_seconds",
        // Hard product cap is 20 minutes; the provider cap is lower and always wins.
        setting_value: String(
          clamp(data.videoMaxDurationSeconds, 3, Math.min(1200, VIDEO_PROVIDER_MAX_SECONDS)),
        ),
      },
      {
        setting_key: "ai_video_max_concurrent",
        setting_value: String(clamp(data.videoMaxConcurrent, 1, 5)),
      },
      {
        setting_key: "ai_video_max_quality",
        setting_value: ["360p", "720p", "1080p"].includes(data.videoMaxQuality)
          ? data.videoMaxQuality
          : "720p",
      },
      { setting_key: "ai_video_download", setting_value: download(data.videoDownload) },
    ];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (const row of rows) {
      await supabaseAdmin
        .from("site_settings")
        .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "setting_key" });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await logAudit(supabaseAdmin as any, admin.id, "ai_media_settings_update", "site_settings", null, {
      imageEnabled: data.imageEnabled,
      videoEnabled: data.videoEnabled,
    });
    return { ok: true };
  });

export const adminMediaAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("./guards.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await requireAdmin(context.supabase as any, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: media } = await supabaseAdmin
      .from("ai_media_generations")
      .select("kind, status, duration_seconds, created_at, user_id");
    const { data: jobs } = await supabaseAdmin
      .from("video_generation_jobs")
      .select("status, actual_duration_seconds");
    const rows = (media ?? []) as {
      kind: string;
      status: string;
      duration_seconds: number | null;
      created_at: string;
      user_id: string;
    }[];
    const jobRows = (jobs ?? []) as { status: string; actual_duration_seconds: number | null }[];
    const today = new Date().toISOString().slice(0, 10);
    const durations = jobRows
      .filter((j) => j.status === "completed" && j.actual_duration_seconds)
      .map((j) => j.actual_duration_seconds as number);
    const byUser = new Map<string, number>();
    for (const r of rows) byUser.set(r.user_id, (byUser.get(r.user_id) ?? 0) + 1);
    const topUsers = [...byUser.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([userId, count]) => ({ userId, count }));
    return {
      images: rows.filter((r) => r.kind === "image").length,
      videosRequested: jobRows.length,
      videosCompleted: jobRows.filter((j) => j.status === "completed").length,
      videosFailed: jobRows.filter((j) => j.status === "failed").length,
      activeJobs: jobRows.filter((j) =>
        ["queued", "planning", "generating", "processing", "stitching"].includes(j.status),
      ).length,
      averageVideoSeconds: durations.length
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : 0,
      today: rows.filter((r) => r.created_at.slice(0, 10) === today).length,
      topUsers,
    };
  });
