import type { SupabaseClient } from "@supabase/supabase-js";

export type ProfileGuard = {
  id: string;
  role: string;
  status: string;
  full_name: string;
  email: string;
};

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Loads the caller's own profile (RLS-scoped) and enforces an active account. */
export async function requireActiveProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<ProfileGuard> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, status, full_name, email")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) throw new HttpError(401, "Unauthorized");
  if (data.status !== "active") throw new HttpError(403, "Account suspended");
  return data as ProfileGuard;
}

/** Enforces the admin role from the trusted database, never from the client. */
export async function requireAdmin(
  supabase: SupabaseClient,
  userId: string,
): Promise<ProfileGuard> {
  const profile = await requireActiveProfile(supabase, userId);
  if (profile.role !== "admin") throw new HttpError(403, "Forbidden");
  return profile;
}

export async function requireChiefAdmin(
  supabase: SupabaseClient,
  userId: string,
): Promise<ProfileGuard> {
  const profile = await requireAdmin(supabase, userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("chief_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) throw new HttpError(403, "Chief Admin permission required");
  return profile;
}

export function assertUuid(value: unknown, label = "id"): string {
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof value !== "string" || !re.test(value)) {
    throw new HttpError(400, `Invalid ${label}`);
  }
  return value;
}

export const BUCKET_FOR_TYPE: Record<string, string> = {
  pdf: "resources",
  word: "resources",
  image: "resources",
  video: "videos",
};

export const ALLOWED_MIME: Record<string, { types: string[]; maxBytes: number }> = {
  pdf: { types: ["application/pdf"], maxBytes: 50 * 1024 * 1024 },
  word: {
    types: [
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    maxBytes: 50 * 1024 * 1024,
  },
  image: {
    types: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: 10 * 1024 * 1024,
  },
  video: {
    types: ["video/mp4", "video/webm", "video/quicktime"],
    maxBytes: 500 * 1024 * 1024,
  },
};

/** Never trust client filenames: derive a safe, UUID-based storage path. */
export function safeStoragePath(resourceId: string, originalName: string): string {
  const ext = (originalName.split(".").pop() ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  return `${resourceId}/${crypto.randomUUID()}${ext ? "." + ext : ""}`;
}

export async function logAudit(
  admin: SupabaseClient,
  adminId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  metadata: Record<string, unknown> = {},
) {
  await admin.from("admin_audit_logs").insert({
    admin_id: adminId,
    action,
    target_type: targetType,
    target_id: targetId,
    metadata,
  });
}
