import { createFileRoute } from "@tanstack/react-router";

type Body = {
  conversation_id?: unknown;
  prompt?: unknown;
  duration_seconds?: unknown;
  aspect_ratio?: unknown;
  quality?: unknown;
  style?: unknown;
};

export const Route = createFileRoute("/api/ai-video")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticate, assertOwnedConversation, json, UUID_RE } = await import(
          "@/lib/api-auth.server"
        );
        const {
          loadMediaSettings,
          countToday,
          planSegmentDurations,
          VIDEO_PROVIDER,
          VIDEO_MODEL,
          VIDEO_PROVIDER_MAX_SECONDS,
          VIDEO_RESOLUTIONS,
          VIDEO_ASPECT_RATIOS,
        } = await import("@/lib/media.server");

        const caller = await authenticate(request);
        if (caller instanceof Response) return caller;
        const { admin, userId } = caller;

        let body: Body;
        try {
          body = (await request.json()) as Body;
        } catch {
          return json(400, "Bad Request");
        }

        const conversationId = String(body.conversation_id ?? "");
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        if (!UUID_RE.test(conversationId)) return json(400, "Invalid conversation");
        if (!prompt) return json(400, "Please describe the video you want.");
        if (prompt.length > 3000) return json(400, "Your video prompt is too long.");
        if (!(await assertOwnedConversation(admin, conversationId, userId)))
          return json(403, "Forbidden");

        const settings = await loadMediaSettings(admin);
        if (!settings.videoEnabled)
          return json(503, "Video generation is currently disabled by the administrator.");

        const requested = Math.max(3, Math.floor(Number(body.duration_seconds) || 8));
        if (requested > VIDEO_PROVIDER_MAX_SECONDS) {
          return json(
            400,
            `The configured video provider can generate up to ${VIDEO_PROVIDER_MAX_SECONDS} seconds per video, so a ${Math.round(
              requested / 60,
            )}-minute video is not currently supported. Please choose a shorter duration.`,
          );
        }
        if (requested > settings.videoMaxDurationSeconds) {
          return json(
            400,
            `The administrator has limited AI videos to ${settings.videoMaxDurationSeconds} seconds.`,
          );
        }

        const aspect = VIDEO_ASPECT_RATIOS.includes(
          String(body.aspect_ratio) as (typeof VIDEO_ASPECT_RATIOS)[number],
        )
          ? String(body.aspect_ratio)
          : "16:9";
        const maxQ = VIDEO_RESOLUTIONS.indexOf(
          settings.videoMaxQuality as (typeof VIDEO_RESOLUTIONS)[number],
        );
        const reqQ = VIDEO_RESOLUTIONS.indexOf(
          String(body.quality ?? "720p") as (typeof VIDEO_RESOLUTIONS)[number],
        );
        const quality =
          VIDEO_RESOLUTIONS[Math.min(reqQ < 0 ? 1 : reqQ, maxQ < 0 ? 2 : maxQ)];
        const style = typeof body.style === "string" ? body.style.slice(0, 120) : null;

        const usedToday = await countToday(admin, userId, "video");
        if (usedToday >= settings.videoDailyLimit)
          return json(429, "You have reached your daily video generation limit.");

        const { count: active } = await admin
          .from("video_generation_jobs")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .in("status", ["queued", "planning", "generating", "processing", "stitching"]);
        if ((active ?? 0) >= settings.videoMaxConcurrent)
          return json(
            429,
            "You already have a video generating. Please wait for it to finish before starting another.",
          );

        const durations = planSegmentDurations(requested);
        const jobId = crypto.randomUUID();
        const storyboard = durations.map((seconds, index) => ({
          scene: index + 1,
          seconds,
          direction:
            index === 0
              ? `Opening scene. ${prompt}${style ? ` Visual style: ${style}.` : ""} Single continuous shot, clear educational framing.`
              : `The scene continues from where it left off. ${prompt} Keep the same subject, style and audio mood; no scene cuts.`,
        }));

        const { error: jobError } = await admin.from("video_generation_jobs").insert({
          id: jobId,
          user_id: userId,
          conversation_id: conversationId,
          prompt,
          requested_duration_seconds: requested,
          aspect_ratio: aspect,
          quality,
          style,
          status: "queued",
          provider: VIDEO_PROVIDER,
          model: VIDEO_MODEL,
          progress: 5,
          storyboard,
          scene_count: durations.length,
        });
        if (jobError) return json(503, "Video generation could not be started. Please try again.");

        await admin.from("video_generation_segments").insert(
          storyboard.map((scene) => ({
            job_id: jobId,
            scene_number: scene.scene,
            prompt: scene.direction,
            duration_seconds: scene.seconds,
            status: "queued",
          })),
        );

        await admin
          .from("ai_messages")
          .insert({ conversation_id: conversationId, role: "user", content: prompt });
        await admin
          .from("ai_conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", conversationId);

        return new Response(
          JSON.stringify({
            job_id: jobId,
            status: "queued",
            scene_count: durations.length,
            requested_duration_seconds: requested,
          }),
          { headers: { "content-type": "application/json" } },
        );
      },
    },
  },
});
