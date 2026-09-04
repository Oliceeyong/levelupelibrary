import { createFileRoute } from "@tanstack/react-router";

/**
 * Advances one step of a video job per call (the browser polls this),
 * so no request is ever held open for the whole generation.
 */
export const Route = createFileRoute("/api/ai-video-status")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticate, json, UUID_RE } = await import("@/lib/api-auth.server");
        const { GATEWAY, gatewayKey, bytesToBase64, VIDEO_MODEL } = await import(
          "@/lib/media.server"
        );

        const caller = await authenticate(request);
        if (caller instanceof Response) return caller;
        const { admin, userId } = caller;

        const body = (await request.json().catch(() => ({}))) as { job_id?: unknown };
        const jobId = String(body.job_id ?? "");
        if (!UUID_RE.test(jobId)) return json(400, "Invalid job");

        const { data: job } = await admin
          .from("video_generation_jobs")
          .select("*")
          .eq("id", jobId)
          .maybeSingle();
        if (!job || job.user_id !== userId) return json(403, "Forbidden");

        const summary = async (extra: Record<string, unknown> = {}) => {
          const { data: fresh } = await admin
            .from("video_generation_jobs")
            .select(
              "id, status, progress, error_message, output_path, scene_count, actual_duration_seconds",
            )
            .eq("id", jobId)
            .maybeSingle();
          let url: string | null = null;
          if (fresh?.output_path) {
            const { data: signed } = await admin.storage
              .from("ai-generated-videos")
              .createSignedUrl(fresh.output_path, 3600);
            url = signed?.signedUrl ?? null;
          }
          return new Response(JSON.stringify({ ...fresh, url, ...extra }), {
            headers: { "content-type": "application/json" },
          });
        };

        if (["completed", "failed", "cancelled"].includes(job.status)) return summary();

        const apiKey = gatewayKey();
        if (!apiKey) return summary();

        const fail = async (message: string) => {
          await admin
            .from("video_generation_jobs")
            .update({ status: "failed", error_message: message })
            .eq("id", jobId);
          return summary();
        };

        const { data: segments } = await admin
          .from("video_generation_segments")
          .select("*")
          .eq("job_id", jobId)
          .order("scene_number");
        const list = segments ?? [];
        const pending = list.find((s) => s.status !== "completed");
        if (!pending) return summary();

        const doneCount = list.filter((s) => s.status === "completed").length;
        const progress = Math.min(95, 10 + Math.round((doneCount / list.length) * 80));

        // --- create the provider job for this scene ---
        if (!pending.provider_job_id) {
          await admin
            .from("video_generation_jobs")
            .update({ status: "generating", progress })
            .eq("id", jobId);

          const input: unknown[] = [{ type: "text", text: pending.prompt }];
          if (pending.scene_number > 1) {
            const previous = list.find((s) => s.scene_number === pending.scene_number - 1);
            if (!previous?.output_path) return await fail("The previous scene is not available.");
            const { data: file } = await admin.storage
              .from("ai-generated-videos")
              .download(previous.output_path);
            if (!file) return await fail("The previous scene could not be loaded.");
            input.push({
              type: "video",
              data: bytesToBase64(await file.arrayBuffer()),
              mime_type: "video/mp4",
            });
          }

          const create = await fetch(`${GATEWAY}/v1/videos`, {
            method: "POST",
            headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
              model: VIDEO_MODEL,
              input,
              response_format: {
                type: "video",
                resolution: job.quality,
                duration: `${pending.duration_seconds}s`,
                ...(pending.scene_number === 1 ? { aspect_ratio: job.aspect_ratio } : {}),
              },
            }),
          });
          if (!create.ok) {
            const payload = (await create.json().catch(() => null)) as { message?: string } | null;
            if (create.status === 429) return summary({ retry: true });
            return await fail(
              payload?.message ?? "Video generation is temporarily unavailable. Please try again.",
            );
          }
          const created = (await create.json()) as { id?: string };
          if (!created.id) return await fail("Video generation could not be started.");
          await admin
            .from("video_generation_segments")
            .update({ status: "generating", provider_job_id: created.id })
            .eq("id", pending.id);
          return summary();
        }

        // --- poll the provider job ---
        const poll = await fetch(`${GATEWAY}/v1/videos/${pending.provider_job_id}`, {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (!poll.ok) return summary({ retry: true });
        const providerJob = (await poll.json()) as {
          status?: string;
          error?: { message?: string };
        };
        if (providerJob.status === "failed") {
          await admin
            .from("video_generation_segments")
            .update({ status: "failed", error_message: providerJob.error?.message ?? null })
            .eq("id", pending.id);
          return await fail(
            providerJob.error?.message ?? "The video generation job failed. Please try again.",
          );
        }
        if (providerJob.status !== "completed") {
          await admin.from("video_generation_jobs").update({ progress }).eq("id", jobId);
          return summary();
        }

        // --- completed: store the clip ---
        await admin
          .from("video_generation_jobs")
          .update({ status: "processing", progress: Math.min(96, progress + 5) })
          .eq("id", jobId);

        const content = await fetch(`${GATEWAY}/v1/videos/${pending.provider_job_id}/content`, {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (!content.ok) return summary({ retry: true });
        const mp4 = await content.arrayBuffer();
        const path = `${userId}/${jobId}/scene-${pending.scene_number}.mp4`;
        const { error: uploadError } = await admin.storage
          .from("ai-generated-videos")
          .upload(path, mp4, { contentType: "video/mp4", upsert: true });
        if (uploadError) return await fail("The generated video could not be saved.");

        await admin
          .from("video_generation_segments")
          .update({
            status: "completed",
            output_path: path,
            completed_at: new Date().toISOString(),
          })
          .eq("id", pending.id);

        const isLast = pending.scene_number === list.length;
        if (!isLast) {
          await admin
            .from("video_generation_jobs")
            .update({ status: "stitching", progress: Math.min(95, progress + 10) })
            .eq("id", jobId);
          return summary();
        }

        // Each extension hop returns the full merged video, so the final scene IS the video.
        const totalSeconds = list.reduce((sum, s) => sum + s.duration_seconds, 0);
        const mediaId = crypto.randomUUID();
        await admin.from("ai_media_generations").insert({
          id: mediaId,
          user_id: userId,
          conversation_id: job.conversation_id,
          kind: "video",
          prompt: job.prompt,
          provider: job.provider,
          model: job.model,
          status: "completed",
          aspect_ratio: job.aspect_ratio,
          quality: job.quality,
          duration_seconds: totalSeconds,
          storage_bucket: "ai-generated-videos",
          storage_path: path,
          job_id: jobId,
          completed_at: new Date().toISOString(),
        });
        await admin
          .from("video_generation_jobs")
          .update({
            status: "completed",
            progress: 100,
            output_path: path,
            actual_duration_seconds: totalSeconds,
            completed_at: new Date().toISOString(),
          })
          .eq("id", jobId);

        if (job.conversation_id) {
          await admin.from("ai_messages").insert({
            conversation_id: job.conversation_id,
            role: "assistant",
            content: `Generated a ${totalSeconds}-second video for: “${job.prompt}”\n\n::media:${mediaId}::`,
          });
          await admin
            .from("ai_conversations")
            .update({ updated_at: new Date().toISOString() })
            .eq("id", job.conversation_id);
        }
        return summary({ media_id: mediaId });
      },
    },
  },
});
