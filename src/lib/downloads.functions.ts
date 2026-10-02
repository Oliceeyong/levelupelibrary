import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Secure download: authorization is decided entirely server-side.
 * Returns a short-lived signed URL and records the download.
 */
export const requestSignedDownload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, requireActiveProfile, BUCKET_FOR_TYPE, HttpError } =
      await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    await requireActiveProfile(context.supabase, context.userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: allowed } = await supabaseAdmin.rpc("can_user_download", {
      _resource_id: data.resourceId,
      _user_id: context.userId,
    });
    if (!allowed) throw new HttpError(403, "Forbidden");

    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, file_path, resource_type, is_published, title")
      .eq("id", data.resourceId)
      .maybeSingle();
    if (!resource) throw new HttpError(404, "Not found");
    if (!resource.is_published) {
      const { data: isAdmin } = await supabaseAdmin.rpc("is_admin", {
        _user_id: context.userId,
      });
      if (!isAdmin) throw new HttpError(403, "Forbidden");
    }

    const bucket = BUCKET_FOR_TYPE[resource.resource_type] ?? "resources";
    const { data: signed, error: signError } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(resource.file_path, 60, { download: true });
    if (signError || !signed) throw new HttpError(500, "Download unavailable");

    const { data: source } = await supabaseAdmin.rpc("download_authorization_source", {
      _resource_id: data.resourceId,
      _user_id: context.userId,
    });

    if (source === "one_time_code") {
      // Spend exactly one active one-time code; fail closed if none can be claimed.
      const { data: code } = await supabaseAdmin
        .from("access_codes")
        .select("id")
        .eq("user_id", context.userId)
        .eq("kind", "one_time")
        .eq("status", "active")
        .order("created_at")
        .limit(1)
        .maybeSingle();
      const { data: spent } = code
        ? await supabaseAdmin
            .from("access_codes")
            .update({ status: "used", used_at: new Date().toISOString(), used_resource_id: data.resourceId })
            .eq("id", code.id)
            .eq("status", "active")
            .select("id")
        : { data: null };
      if (!spent?.length) throw new HttpError(403, "Your one-time code has already been used");
    }

    await supabaseAdmin.from("download_history").insert({
      resource_id: data.resourceId,
      user_id: context.userId,
      authorization_source: source ?? "unknown",
    });

    return { url: signed.signedUrl, title: resource.title };
  });

/** Signed URL for a cover image (private bucket, published resources only). */
export const getCoverUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid } = await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    const { data: resource } = await context.supabase
      .from("resources")
      .select("cover_path")
      .eq("id", data.resourceId)
      .maybeSingle();
    if (!resource?.cover_path) return { url: null };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed } = await supabaseAdmin.storage
      .from("covers")
      .createSignedUrl(resource.cover_path, 300);
    return { url: signed?.signedUrl ?? null };
  });

/** Ask an administrator for download access. */
export const requestDownloadAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, requireActiveProfile } = await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    const profile = await requireActiveProfile(context.supabase, context.userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: allowed } = await supabaseAdmin.rpc("can_user_download", {
      _resource_id: data.resourceId,
      _user_id: context.userId,
    });
    if (allowed) return { status: "already_authorized" as const };

    const { data: existing } = await supabaseAdmin
      .from("download_requests")
      .select("id")
      .eq("resource_id", data.resourceId)
      .eq("user_id", context.userId)
      .eq("status", "pending")
      .maybeSingle();
    if (existing) return { status: "pending" as const };

    const { error } = await supabaseAdmin.from("download_requests").insert({
      resource_id: data.resourceId,
      user_id: context.userId,
      status: "pending",
    });
    if (error) return { status: "pending" as const };

    const { data: admins } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .eq("status", "active");
    if (admins?.length) {
      await supabaseAdmin.from("notifications").insert(
        admins.map((a: { id: string }) => ({
          user_id: a.id,
          title: "New download request",
          message: `${profile.full_name} requested download access to a resource.`,
          type: "download_request",
        })),
      );
    }
    return { status: "pending" as const };
  });

export const listMyRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("download_requests")
      .select("id, status, requested_at, admin_note, resources(id, title)")
      .eq("user_id", context.userId)
      .order("requested_at", { ascending: false });
    return data ?? [];
  });

/**
 * In-app viewing for any active member: a short-lived inline link to a
 * published file. It is not a download grant — downloading still goes through
 * requestSignedDownload and its permission checks.
 */
export const getResourceViewUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, requireActiveProfile, BUCKET_FOR_TYPE, HttpError } =
      await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    await requireActiveProfile(context.supabase, context.userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, file_path, resource_type, mime_type, is_published")
      .eq("id", data.resourceId)
      .maybeSingle();
    if (!resource) throw new HttpError(404, "Not found");
    if (!resource.is_published) {
      const { data: isAdmin } = await supabaseAdmin.rpc("is_admin", { _user_id: context.userId });
      if (!isAdmin) throw new HttpError(403, "Forbidden");
    }

    const bucket = BUCKET_FOR_TYPE[resource.resource_type] ?? "resources";
    const { data: signed } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(resource.file_path, 900);
    return {
      url: signed?.signedUrl ?? null,
      kind: resource.resource_type as string,
      mime: (resource.mime_type as string | null) ?? null,
    };
  });
