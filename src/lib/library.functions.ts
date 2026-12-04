import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ResourceRow = {
  id: string;
  title: string;
  author: string | null;
  description: string | null;
  resource_type: string;
  category_id: string | null;
  is_featured: boolean;
  is_published: boolean;
  created_at: string;
  cover_path: string | null;
  file_size?: number | null;
  mime_type?: string | null;
  tags: string[];
};

export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("profiles")
      .select("*")
      .eq("id", context.userId)
      .maybeSingle();
    return data;
  });

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: Record<string, unknown>) => input)
  .handler(async ({ data, context }) => {
    const allowed = [
      "full_name",
      "gender",
      "phone",
      "institution",
      "department",
      "occupation",
      "avatar_url",
    ] as const;
    const patch: Record<string, unknown> = {};
    for (const key of allowed) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (patch["gender"] !== undefined && patch["gender"] !== null) {
      if (!["male", "female", "prefer_not_to_say"].includes(String(patch["gender"]))) {
        throw new Error("Invalid gender");
      }
    }
    const { error } = await context.supabase
      .from("profiles")
      .update(patch as never)
      .eq("id", context.userId);
    if (error) throw new Error("Could not update profile");
    return { ok: true };
  });

export const listCategories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("categories")
      .select("id, name, description")
      .order("name");
    return data ?? [];
  });

export const listResources = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { search?: string; categoryId?: string; type?: string } | undefined) => input ?? {},
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("resources")
      .select(
        "id, title, author, description, resource_type, category_id, is_featured, is_published, created_at, cover_path, tags",
      )
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .limit(200);

    if (data.search) {
      const term = data.search.replace(/[%,()]/g, " ").trim();
      if (term) query = query.or(`title.ilike.%${term}%,author.ilike.%${term}%`);
    }
    if (data.categoryId) query = query.eq("category_id", data.categoryId);
    if (data.type) query = query.eq("resource_type", data.type);

    const { data: rows } = await query;
    return (rows ?? []) as unknown as ResourceRow[];
  });

export const getResource = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid } = await import("./guards.server");
    assertUuid(data.id, "resource id");

    const { data: rawResource } = await context.supabase
      .from("resources")
      .select(
        "id, title, author, description, resource_type, category_id, is_featured, is_published, created_at, cover_path, file_size, mime_type, tags",
      )
      .eq("id", data.id)
      .maybeSingle();
    const resource = rawResource as unknown as ResourceRow | null;
    if (!resource) throw new Error("Resource not found");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: canDownload } = await supabaseAdmin.rpc("can_user_download", {
      _resource_id: data.id,
      _user_id: context.userId,
    });

    const { data: fav } = await context.supabase
      .from("favorites")
      .select("id")
      .eq("resource_id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();

    const { data: pending } = await context.supabase
      .from("download_requests")
      .select("id, status")
      .eq("resource_id", data.id)
      .eq("user_id", context.userId)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return {
      resource,
      canDownload: Boolean(canDownload),
      isFavorite: Boolean(fav),
      requestStatus: pending?.status ?? null,
    };
  });

export const toggleFavorite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid } = await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    const { data: existing } = await context.supabase
      .from("favorites")
      .select("id")
      .eq("resource_id", data.resourceId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (existing) {
      await context.supabase.from("favorites").delete().eq("id", existing.id);
      return { favorite: false };
    }
    await context.supabase
      .from("favorites")
      .insert({ resource_id: data.resourceId, user_id: context.userId });
    return { favorite: true };
  });

export const listMyFavorites = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("favorites")
      .select("resource_id, resources(id, title, author, resource_type, created_at)")
      .eq("user_id", context.userId);
    return data ?? [];
  });

export const listMyDownloads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("download_history")
      .select("id, downloaded_at, authorization_source, resources(id, title)")
      .eq("user_id", context.userId)
      .order("downloaded_at", { ascending: false })
      .limit(100);
    return data ?? [];
  });

export const listMyNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("notifications")
      .select("id, title, message, type, is_read, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    return data ?? [];
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id?: string } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", context.userId)
      .eq("is_read", false);
    if (data.id) {
      const { assertUuid } = await import("./guards.server");
      assertUuid(data.id, "notification id");
      query = query.eq("id", data.id);
    }
    await query;
    return { ok: true };
  });
