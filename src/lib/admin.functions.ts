import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type AdminResourceRow = {
  id: string;
  title: string;
  author: string | null;
  resource_type: string;
  is_published: boolean;
  is_featured: boolean;
  created_at: string;
  category_id: string | null;
  tags: string[];
};

export type AdminUser = {
  id: string;
  full_name: string;
  email: string;
  gender: string | null;
  phone: string | null;
  institution: string | null;
  department: string | null;
  occupation: string | null;
  role: string;
  status: string;
  is_chief_admin: boolean;
  created_at: string;
  groups: { id: string; name: string }[];
  download_count: number;
};

async function adminContext(supabase: unknown, userId: string) {
  const { requireAdmin } = await import("./guards.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const profile = await requireAdmin(supabase as any, userId);
  return { profile, supabaseAdmin };
}

/* ---------------- users ---------------- */

export const adminListUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (
      input:
        | { search?: string; gender?: string; status?: string; role?: string; groupId?: string }
        | undefined,
    ) => input ?? {},
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await adminContext(context.supabase, context.userId);

    let query = supabaseAdmin
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (data.gender) query = query.eq("gender", data.gender);
    if (data.status) query = query.eq("status", data.status);
    if (data.role) query = query.eq("role", data.role);
    if (data.search) {
      const term = data.search.replace(/[%,()]/g, " ").trim();
      if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`);
    }
    const { data: profiles } = await query;

    const { data: memberships } = await supabaseAdmin
      .from("group_members")
      .select("user_id, group_id, groups(id, name)");
    const { data: chiefAdmins } = await supabaseAdmin.from("chief_admins").select("user_id");
    const chiefAdminIds = new Set(
      (chiefAdmins ?? []).map((row: { user_id: string }) => row.user_id),
    );
    const { data: history } = await supabaseAdmin.from("download_history").select("user_id");

    const counts = new Map<string, number>();
    for (const row of history ?? []) {
      counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
    }

    let users: AdminUser[] = (profiles ?? []).map((p: Record<string, unknown>) => ({
      ...(p as unknown as AdminUser),
      is_chief_admin: chiefAdminIds.has(String(p["id"])),
      groups: (memberships ?? [])
        .filter((m: { user_id: string }) => m.user_id === p["id"])
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((m: any) => ({ id: m.group_id as string, name: (m.groups?.name ?? "") as string })),
      download_count: counts.get(String(p["id"])) ?? 0,
    }));

    if (data.groupId) {
      users = users.filter((u) => u.groups.some((g) => g.id === data.groupId));
    }

    const stats = {
      total: users.length,
      male: users.filter((u) => u["gender"] === "male").length,
      female: users.filter((u) => u["gender"] === "female").length,
      prefer_not_to_say: users.filter((u) => u["gender"] === "prefer_not_to_say").length,
      unspecified: users.filter((u) => !u["gender"]).length,
      suspended: users.filter((u) => u["status"] === "suspended").length,
    };
    const { data: chiefAdmin } = await supabaseAdmin
      .from("chief_admins")
      .select("user_id")
      .eq("user_id", context.userId)
      .maybeSingle();

    return { users, stats, canManageRoles: Boolean(chiefAdmin), currentUserId: context.userId };
  });

export const adminSetUserStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; status: "active" | "suspended" }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, logAudit, HttpError } = await import("./guards.server");
    assertUuid(data.userId, "user id");
    if (!["active", "suspended"].includes(data.status)) throw new HttpError(400, "Invalid status");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);
    if (data.userId === profile.id) throw new HttpError(400, "You cannot change your own status");
    const { data: targetChief } = await supabaseAdmin
      .from("chief_admins")
      .select("user_id")
      .eq("user_id", data.userId)
      .maybeSingle();
    if (targetChief) throw new HttpError(400, "Chief Admin account status is protected");

    const { error: updateError } = await supabaseAdmin
      .from("profiles")
      .update({ status: data.status })
      .eq("id", data.userId);
    if (updateError) throw new HttpError(500, "Could not update account status");
    await logAudit(
      supabaseAdmin,
      profile.id,
      data.status === "suspended" ? "user_suspended" : "user_activated",
      "profile",
      data.userId,
    );
    return { ok: true };
  });

export const adminSetUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; role: "user" | "admin" }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, logAudit, HttpError, requireChiefAdmin } = await import("./guards.server");
    assertUuid(data.userId, "user id");
    if (!["user", "admin"].includes(data.role)) throw new HttpError(400, "Invalid role");
    const profile = await requireChiefAdmin(context.supabase, context.userId);
    if (data.userId === profile.id && data.role !== "admin") {
      throw new HttpError(400, "You cannot remove your own Chief Admin access");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: target, error: targetError } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("id", data.userId)
      .maybeSingle();
    if (targetError || !target) throw new HttpError(404, "User not found");
    const { data: targetChief } = await supabaseAdmin
      .from("chief_admins")
      .select("user_id")
      .eq("user_id", data.userId)
      .maybeSingle();
    if (targetChief && data.role !== "admin") {
      throw new HttpError(400, "Chief Admin access cannot be removed here");
    }
    const { error: updateError } = await supabaseAdmin
      .from("profiles")
      .update({ role: data.role })
      .eq("id", data.userId);
    if (updateError) throw new HttpError(500, "Could not update the user role");
    await logAudit(supabaseAdmin, profile.id, "role_changed", "profile", data.userId, {
      role: data.role,
    });
    return { ok: true };
  });

/* ---------------- groups ---------------- */

export const adminListGroups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await adminContext(context.supabase, context.userId);
    const { data } = await supabaseAdmin
      .from("groups")
      .select("id, name, description, created_at")
      .order("name");
    return data ?? [];
  });

export const adminCreateGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { name: string; description?: string }) => input)
  .handler(async ({ data, context }) => {
    const { logAudit, HttpError } = await import("./guards.server");
    const name = (data.name ?? "").trim();
    if (name.length < 2) throw new HttpError(400, "Group name is too short");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);
    const { data: group, error } = await supabaseAdmin
      .from("groups")
      .insert({ name, description: data.description ?? null })
      .select("id")
      .maybeSingle();
    if (error) throw new HttpError(400, "A group with that name already exists");
    await logAudit(supabaseAdmin, profile.id, "group_created", "group", group?.id ?? null, {
      name,
    });
    return { ok: true };
  });

export const adminSetGroupMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; groupId: string; member: boolean }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, logAudit } = await import("./guards.server");
    assertUuid(data.userId, "user id");
    assertUuid(data.groupId, "group id");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);
    if (data.member) {
      await supabaseAdmin
        .from("group_members")
        .upsert(
          { user_id: data.userId, group_id: data.groupId },
          { onConflict: "group_id,user_id" },
        );
    } else {
      await supabaseAdmin
        .from("group_members")
        .delete()
        .eq("user_id", data.userId)
        .eq("group_id", data.groupId);
    }
    await logAudit(
      supabaseAdmin,
      profile.id,
      data.member ? "user_added_to_group" : "user_removed_from_group",
      "group",
      data.groupId,
      { user_id: data.userId },
    );
    return { ok: true };
  });

/* ---------------- permissions ---------------- */

export const adminGetResourceAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid } = await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    const { supabaseAdmin } = await adminContext(context.supabase, context.userId);

    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, title, resource_type, is_published")
      .eq("id", data.resourceId)
      .maybeSingle();

    const { data: permissions } = await supabaseAdmin
      .from("download_permissions")
      .select(
        "id, permission_type, user_id, group_id, expires_at, created_at, profiles:user_id(full_name, email), groups:group_id(name)",
      )
      .eq("resource_id", data.resourceId);

    const { data: requests } = await supabaseAdmin
      .from("download_requests")
      .select("id, status, requested_at, admin_note, user_id, profiles:user_id(full_name, email)")
      .eq("resource_id", data.resourceId)
      .order("requested_at", { ascending: false });

    const { data: groups } = await supabaseAdmin.from("groups").select("id, name").order("name");
    const { data: users } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, email")
      .order("full_name")
      .limit(500);

    const list = permissions ?? [];
    const mode = list.some((p: { permission_type: string }) => p.permission_type === "all_users")
      ? "All Users"
      : list.some((p: { permission_type: string }) => p.permission_type === "group")
        ? "Specific Groups"
        : list.some((p: { permission_type: string }) => p.permission_type === "individual")
          ? "Specific Users"
          : "Nobody";

    return {
      resource,
      permissions: list,
      requests: requests ?? [],
      groups: groups ?? [],
      users: users ?? [],
      mode,
    };
  });

export const adminGrantPermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      resourceId: string;
      permissionType: "individual" | "group" | "all_users";
      userId?: string;
      groupId?: string;
      expiresAt?: string | null;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { assertUuid, logAudit, HttpError } = await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);

    const row: Record<string, unknown> = {
      resource_id: data.resourceId,
      permission_type: data.permissionType,
      created_by: profile.id,
      expires_at: data.expiresAt ?? null,
      user_id: null,
      group_id: null,
    };
    if (data.permissionType === "individual") {
      row["user_id"] = assertUuid(data.userId, "user id");
    } else if (data.permissionType === "group") {
      row["group_id"] = assertUuid(data.groupId, "group id");
    } else if (data.permissionType !== "all_users") {
      throw new HttpError(400, "Invalid permission type");
    }

    const { error } = await supabaseAdmin.from("download_permissions").insert(row as never);
    if (error && !error.message.includes("duplicate")) {
      throw new HttpError(400, "Could not grant permission");
    }
    await logAudit(supabaseAdmin, profile.id, "permission_granted", "resource", data.resourceId, {
      permission_type: data.permissionType,
      user_id: data.userId ?? null,
      group_id: data.groupId ?? null,
    });
    return { ok: true };
  });

export const adminRevokePermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { permissionId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, logAudit } = await import("./guards.server");
    assertUuid(data.permissionId, "permission id");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);
    await supabaseAdmin.from("download_permissions").delete().eq("id", data.permissionId);
    await logAudit(
      supabaseAdmin,
      profile.id,
      "permission_revoked",
      "permission",
      data.permissionId,
    );
    return { ok: true };
  });

/* ---------------- requests ---------------- */

export const adminListRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await adminContext(context.supabase, context.userId);
    const { data } = await supabaseAdmin
      .from("download_requests")
      .select(
        "id, status, requested_at, admin_note, user_id, resource_id, profiles:user_id(full_name, email), resources:resource_id(title)",
      )
      .order("requested_at", { ascending: false })
      .limit(300);
    return data ?? [];
  });

export const adminReviewRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { requestId: string; decision: "approved" | "rejected"; note?: string }) => input,
  )
  .handler(async ({ data, context }) => {
    const { assertUuid, logAudit, HttpError } = await import("./guards.server");
    assertUuid(data.requestId, "request id");
    if (!["approved", "rejected"].includes(data.decision))
      throw new HttpError(400, "Invalid decision");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);

    const { data: request } = await supabaseAdmin
      .from("download_requests")
      .select("id, user_id, resource_id, status")
      .eq("id", data.requestId)
      .maybeSingle();
    if (!request) throw new HttpError(404, "Request not found");

    await supabaseAdmin
      .from("download_requests")
      .update({
        status: data.decision,
        reviewed_at: new Date().toISOString(),
        reviewed_by: profile.id,
        admin_note: data.note ?? null,
      })
      .eq("id", data.requestId);

    await supabaseAdmin.from("notifications").insert({
      user_id: request.user_id,
      title:
        data.decision === "approved" ? "Download request approved" : "Download request reviewed",
      message:
        data.decision === "approved"
          ? "Your download request has been approved."
          : "Your download request has been reviewed.",
      type: "download_request",
    });

    await logAudit(
      supabaseAdmin,
      profile.id,
      data.decision === "approved" ? "request_approved" : "request_rejected",
      "download_request",
      data.requestId,
    );
    return { ok: true };
  });

/* ---------------- resources ---------------- */

export const adminListResources = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await adminContext(context.supabase, context.userId);
    const { data } = await supabaseAdmin
      .from("resources")
      .select(
        "id, title, author, resource_type, is_published, is_featured, created_at, category_id, tags",
      )
      .order("created_at", { ascending: false })
      .limit(500);
    return (data ?? []) as unknown as AdminResourceRow[];
  });

/** Validates the upload server-side, then stores it under a UUID-based path. */
export const adminUploadResource = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: FormData) => {
    if (!(input instanceof FormData)) throw new Error("Invalid upload");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { ALLOWED_MIME, BUCKET_FOR_TYPE, safeStoragePath, logAudit, HttpError } =
      await import("./guards.server");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);

    const title = String(data.get("title") ?? "").trim();
    const resourceType = String(data.get("resource_type") ?? "");
    const file = data.get("file");
    const cover = data.get("cover");

    if (!title) throw new HttpError(400, "Title is required");
    const rules = ALLOWED_MIME[resourceType];
    if (!rules) throw new HttpError(400, "Unsupported resource type");
    if (!(file instanceof File)) throw new HttpError(400, "File is required");
    if (!rules.types.includes(file.type)) throw new HttpError(400, "Unsupported file type");
    if (file.size > rules.maxBytes) throw new HttpError(400, "File is too large");

    // signature check where practical
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const sig = Array.from(head)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    if (resourceType === "pdf" && !sig.startsWith("25504446")) {
      throw new HttpError(400, "File does not look like a PDF");
    }
    if (
      resourceType === "image" &&
      !(sig.startsWith("ffd8ff") || sig.startsWith("89504e47") || sig.includes("52494646"))
    ) {
      throw new HttpError(400, "File does not look like an image");
    }

    const resourceId = crypto.randomUUID();
    const bucket = BUCKET_FOR_TYPE[resourceType] ?? "resources";
    const filePath = safeStoragePath(resourceId, file.name);

    const { error: uploadError } = await supabaseAdmin.storage
      .from(bucket)
      .upload(filePath, file, { contentType: file.type, upsert: false });
    if (uploadError) throw new HttpError(500, "Upload failed");

    let coverPath: string | null = null;
    if (cover instanceof File && cover.size > 0) {
      if (
        !ALLOWED_MIME["image"]!.types.includes(cover.type) ||
        cover.size > ALLOWED_MIME["image"]!.maxBytes
      ) {
        throw new HttpError(400, "Unsupported cover image");
      }
      coverPath = safeStoragePath(resourceId, cover.name);
      await supabaseAdmin.storage
        .from("covers")
        .upload(coverPath, cover, { contentType: cover.type, upsert: false });
    }

    const categoryId = String(data.get("category_id") ?? "") || null;
    const { error } = await supabaseAdmin.from("resources").insert({
      id: resourceId,
      title,
      author: String(data.get("author") ?? "") || null,
      description: String(data.get("description") ?? "") || null,
      category_id: categoryId,
      resource_type: resourceType,
      file_path: filePath,
      cover_path: coverPath,
      file_size: file.size,
      mime_type: file.type,
      is_published: String(data.get("is_published") ?? "true") === "true",
      uploaded_by: profile.id,
    });
    if (error) throw new HttpError(500, "Could not save resource");

    await logAudit(supabaseAdmin, profile.id, "resource_uploaded", "resource", resourceId, {
      title,
    });
    return { ok: true, id: resourceId };
  });

export const adminDeleteResource = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { assertUuid, BUCKET_FOR_TYPE, logAudit, HttpError } = await import("./guards.server");
    assertUuid(data.resourceId, "resource id");
    const { profile, supabaseAdmin } = await adminContext(context.supabase, context.userId);

    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, file_path, cover_path, resource_type, title")
      .eq("id", data.resourceId)
      .maybeSingle();
    if (!resource) throw new HttpError(404, "Resource not found");

    const bucket = BUCKET_FOR_TYPE[resource.resource_type] ?? "resources";
    await supabaseAdmin.storage.from(bucket).remove([resource.file_path]);
    if (resource.cover_path) {
      await supabaseAdmin.storage.from("covers").remove([resource.cover_path]);
    }
    // cascades remove permissions, requests, favorites, history and chunks
    await supabaseAdmin.from("resources").delete().eq("id", data.resourceId);

    await logAudit(supabaseAdmin, profile.id, "resource_deleted", "resource", data.resourceId, {
      title: resource.title,
    });
    return { ok: true };
  });

export const adminDashboardStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await adminContext(context.supabase, context.userId);
    const [{ data: profiles }, { data: resources }, { data: requests }, { data: history }] =
      await Promise.all([
        supabaseAdmin.from("profiles").select("gender, status"),
        supabaseAdmin.from("resources").select("id, is_published"),
        supabaseAdmin.from("download_requests").select("status"),
        supabaseAdmin.from("download_history").select("id"),
      ]);
    const p = profiles ?? [];
    return {
      users: p.length,
      male: p.filter((r: { gender: string | null }) => r.gender === "male").length,
      female: p.filter((r: { gender: string | null }) => r.gender === "female").length,
      prefer_not_to_say: p.filter(
        (r: { gender: string | null }) => r.gender === "prefer_not_to_say",
      ).length,
      suspended: p.filter((r: { status: string }) => r.status === "suspended").length,
      resources: (resources ?? []).length,
      published: (resources ?? []).filter((r: { is_published: boolean }) => r.is_published).length,
      pendingRequests: (requests ?? []).filter((r: { status: string }) => r.status === "pending")
        .length,
      downloads: (history ?? []).length,
    };
  });
