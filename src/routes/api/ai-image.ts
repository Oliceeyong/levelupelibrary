import { createFileRoute } from "@tanstack/react-router";

type Body = {
  conversation_id?: unknown;
  prompt?: unknown;
  aspect_ratio?: unknown;
  quality?: unknown;
  count?: unknown;
};

export const Route = createFileRoute("/api/ai-image")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticate, assertOwnedConversation, json, UUID_RE } = await import(
          "@/lib/api-auth.server"
        );
        const {
          loadMediaSettings,
          countToday,
          IMAGE_SIZES,
          IMAGE_QUALITIES,
          IMAGE_MODEL,
          IMAGE_PROVIDER,
          GATEWAY,
          gatewayKey,
          base64ToBytes,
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
        if (!prompt) return json(400, "Please describe the image you want.");
        if (prompt.length > 2000) return json(400, "Your image prompt is too long.");
        if (!(await assertOwnedConversation(admin, conversationId, userId)))
          return json(403, "Forbidden");

        const settings = await loadMediaSettings(admin);
        if (!settings.imageEnabled)
          return json(503, "Image generation is currently disabled by the administrator.");

        const ratio = String(body.aspect_ratio ?? "1:1");
        const size = IMAGE_SIZES[ratio] ?? IMAGE_SIZES["1:1"];
        const maxQualityIndex = IMAGE_QUALITIES.indexOf(
          settings.imageMaxQuality as (typeof IMAGE_QUALITIES)[number],
        );
        const requestedIndex = IMAGE_QUALITIES.indexOf(
          String(body.quality ?? "low") as (typeof IMAGE_QUALITIES)[number],
        );
        const quality =
          IMAGE_QUALITIES[
            Math.min(requestedIndex < 0 ? 0 : requestedIndex, maxQualityIndex < 0 ? 2 : maxQualityIndex)
          ];
        const count = Math.max(
          1,
          Math.min(settings.imageMaxPerRequest, Math.floor(Number(body.count) || 1)),
        );

        const used = await countToday(admin, userId, "image");
        if (used + count > settings.imageDailyLimit)
          return json(429, "You have reached your daily image generation limit.");

        const apiKey = gatewayKey();
        if (!apiKey)
          return json(503, "Image generation is temporarily unavailable. Please try again.");

        await admin
          .from("ai_messages")
          .insert({ conversation_id: conversationId, role: "user", content: prompt });

        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const send = (obj: unknown) => {
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
              } catch {
                /* client disconnected */
              }
            };

            const mediaIds: string[] = [];
            for (let i = 0; i < count; i += 1) {
              send({ type: "status", message: `Generating image ${i + 1} of ${count}…` });
              let b64: string | null = null;
              let failure: string | null = null;
              try {
                const upstream = await fetch(`${GATEWAY}/v1/images/generations`, {
                  method: "POST",
                  headers: {
                    "content-type": "application/json",
                    Authorization: `Bearer ${apiKey}`,
                  },
                  body: JSON.stringify({
                    model: IMAGE_MODEL,
                    prompt,
                    size,
                    quality,
                    n: 1,
                  }),
                });
                if (!upstream.ok) {
                  const payload = (await upstream.json().catch(() => null)) as {
                    error?: { message?: string };
                    message?: string;
                  } | null;
                  failure =
                    upstream.status === 400
                      ? payload?.error?.message ??
                        payload?.message ??
                        "That prompt could not be used for image generation."
                      : upstream.status === 429
                        ? "Image generation is busy. Please try again shortly."
                        : "Image generation is temporarily unavailable. Please try again.";
                } else {
                  const jsonBody = (await upstream.json()) as { data?: { b64_json?: string }[] };
                  b64 = jsonBody.data?.[0]?.b64_json ?? null;
                  if (!b64) failure = "Image generation returned no image. Please try again.";
                }
              } catch {
                failure = "Image generation is temporarily unavailable. Please try again.";
              }

              if (!b64) {
                await admin.from("ai_media_generations").insert({
                  user_id: userId,
                  conversation_id: conversationId,
                  kind: "image",
                  prompt,
                  provider: IMAGE_PROVIDER,
                  model: IMAGE_MODEL,
                  status: "failed",
                  aspect_ratio: ratio,
                  quality,
                  error_message: failure,
                });
                send({ type: "error", message: failure });
                break;
              }

              const id = crypto.randomUUID();
              const path = `${userId}/${id}.png`;
              const { error: uploadError } = await admin.storage
                .from("ai-generated-images")
                .upload(path, base64ToBytes(b64), { contentType: "image/png", upsert: true });
              if (uploadError) {
                send({ type: "error", message: "The generated image could not be saved." });
                break;
              }

              await admin.from("ai_media_generations").insert({
                id,
                user_id: userId,
                conversation_id: conversationId,
                kind: "image",
                prompt,
                provider: IMAGE_PROVIDER,
                model: IMAGE_MODEL,
                status: "completed",
                aspect_ratio: ratio,
                quality,
                storage_bucket: "ai-generated-images",
                storage_path: path,
                completed_at: new Date().toISOString(),
              });
              mediaIds.push(id);

              const { data: signed } = await admin.storage
                .from("ai-generated-images")
                .createSignedUrl(path, 3600);
              send({ type: "image", id, url: signed?.signedUrl ?? null, prompt });
            }

            if (mediaIds.length) {
              const content = `Generated ${mediaIds.length > 1 ? `${mediaIds.length} images` : "an image"} for: “${prompt}”\n\n${mediaIds
                .map((id) => `::media:${id}::`)
                .join("\n")}`;
              await admin
                .from("ai_messages")
                .insert({ conversation_id: conversationId, role: "assistant", content });
              await admin
                .from("ai_conversations")
                .update({ updated_at: new Date().toISOString() })
                .eq("id", conversationId);
              send({ type: "done" });
            }
            try {
              controller.close();
            } catch {
              /* already closed */
            }
          },
        });

        return new Response(stream, {
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
          },
        });
      },
    },
  },
});
