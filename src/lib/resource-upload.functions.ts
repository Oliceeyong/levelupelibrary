import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { checkResourceFile } from "./resource-formats";

type FileMeta = { name: string; type: string; size: number };

/**
 * Step 1: validate the file and hand back one-time signed upload slots.
 * The browser then sends bytes straight to storage (no server relay).
 */
export const adminCreateResourceUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { file: FileMeta; cover?: FileMeta | null }) => input)
  .handler(async ({ data, context }) => {
    const { requireAdmin, HttpError } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const f = data.file;
    const check = checkResourceFile(String(f?.name ?? ""), String(f?.type ?? ""), Number(f?.size));
    if (!check.ok) throw new HttpError(400, check.error);

    const resourceId = crypto.randomUUID();
    const filePath = `${resourceId}/${crypto.randomUUID()}.${check.ext}`;
    const fileSlot = await supabaseAdmin.storage.from(check.bucket).createSignedUploadUrl(filePath);
    if (fileSlot.error || !fileSlot.data) throw new HttpError(500, "Could not prepare the upload");

    let cover: { path: string; signedUrl: string; mime: string } | null = null;
    if (data.cover && data.cover.size > 0) {
      const c = checkResourceFile(data.cover.name, data.cover.type, data.cover.size);
      if (!c.ok || c.kind !== "image" || data.cover.size > 10 * 1024 * 1024 || c.ext === "svg") {
        throw new HttpError(400, "Cover must be a JPG, PNG, GIF or WEBP image up to 10 MB");
      }
      const coverPath = `${resourceId}/${crypto.randomUUID()}.${c.ext}`;
      const slot = await supabaseAdmin.storage.from("covers").createSignedUploadUrl(coverPath);
      if (slot.error || !slot.data) throw new HttpError(500, "Could not prepare the cover upload");
      cover = { path: coverPath, signedUrl: slot.data.signedUrl, mime: c.mime };
    }

    return {
      resourceId,
      kind: check.kind,
      mime: check.mime,
      file: { path: filePath, signedUrl: fileSlot.data.signedUrl },
      cover,
    };
  });

/**
 * Step 2: after the bytes are stored, confirm they exist and save the record.
 * Nothing is marked published until storage confirms the object.
 */
export const adminFinalizeResource = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      resourceId: string;
      filePath: string;
      coverPath?: string | null;
      fileName: string;
      fileType: string;
      fileSize: number;
      title: string;
      author?: string;
      description?: string;
      categoryId?: string | null;
      isPublished?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, assertUuid, logAudit, HttpError } = await import("./guards.server");
    const profile = await requireAdmin(context.supabase, context.userId);
    const resourceId = assertUuid(data.resourceId, "resource id");
    const title = String(data.title ?? "").trim().slice(0, 300);
    if (!title) throw new HttpError(400, "Title is required");

    const check = checkResourceFile(data.fileName, data.fileType, Number(data.fileSize));
    if (!check.ok) throw new HttpError(400, check.error);
    if (!data.filePath.startsWith(`${resourceId}/`) || data.filePath.includes("..")) {
      throw new HttpError(400, "Invalid upload path");
    }
    if (data.coverPath && (!data.coverPath.startsWith(`${resourceId}/`) || data.coverPath.includes(".."))) {
      throw new HttpError(400, "Invalid cover path");
    }
    const categoryId = data.categoryId ? assertUuid(data.categoryId, "category id") : null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const objectName = data.filePath.slice(resourceId.length + 1);
    const { data: listed } = await supabaseAdmin.storage
      .from(check.bucket)
      .list(resourceId, { search: objectName, limit: 5 });
    const stored = (listed ?? []).find((o) => o.name === objectName);
    if (!stored) throw new HttpError(400, "The file has not finished uploading yet");
    const storedSize = Number((stored.metadata as { size?: number } | null)?.size ?? data.fileSize);

    const { error } = await supabaseAdmin.from("resources").insert({
      id: resourceId,
      title,
      author: data.author?.trim().slice(0, 200) || null,
      description: data.description?.trim().slice(0, 5000) || null,
      category_id: categoryId,
      resource_type: check.kind,
      file_path: data.filePath,
      cover_path: data.coverPath ?? null,
      file_size: storedSize,
      mime_type: check.mime,
      is_published: data.isPublished !== false,
      uploaded_by: profile.id,
    });
    if (error) throw new HttpError(500, "Could not save the resource");

    // audit is secondary — don't hold the response on it failing
    void logAudit(supabaseAdmin, profile.id, "resource_uploaded", "resource", resourceId, {
      title,
      kind: check.kind,
      size: storedSize,
    }).catch(() => {});
    return { ok: true, id: resourceId };
  });
