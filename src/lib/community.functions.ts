import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertUuid, requireActiveProfile, requireAdmin, logAudit } from "@/lib/guards.server";

const PAGE = 15;
const MAX_LEN = 4000;

function cleanText(value: unknown, label = "Message"): string {
  const text = String(value ?? "").trim();
  if (!text) throw new Error(`${label} cannot be empty`);
  if (text.length > MAX_LEN) throw new Error(`${label} is too long`);
  return text;
}

async function moderate(
  supabase: Parameters<typeof requireActiveProfile>[0],
  userId: string,
  text: string,
  sourceType: "dm_message" | "community_message" | "forum_post" | "forum_reply",
  sourceId: string,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { moderateAndAlert } = await import("@/lib/moderation.server");
  try {
    await moderateAndAlert({
      supabase,
      admin: supabaseAdmin,
      text,
      userId,
      sourceType,
      sourceId,
    });
  } catch {
    /* moderation must never block delivery */
  }
}

type ProfileLite = { id: string; full_name: string | null; avatar_url: string | null; role?: string };

async function attachAuthors<T extends { user_id?: string; sender_id?: string }>(
  supabase: Parameters<typeof requireActiveProfile>[0],
  rows: T[],
): Promise<Array<T & { author: ProfileLite | null }>> {
  const ids = [...new Set(rows.map((r) => r.user_id ?? r.sender_id).filter(Boolean))] as string[];
  if (!ids.length) return rows.map((r) => ({ ...r, author: null }));
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url, role")
    .in("id", ids);
  const map = new Map((data ?? []).map((p: ProfileLite) => [p.id, p]));
  return rows.map((r) => ({ ...r, author: map.get((r.user_id ?? r.sender_id)!) ?? null }));
}

async function attachReactions(
  supabase: Parameters<typeof requireActiveProfile>[0],
  targetType: string,
  ids: string[],
  userId: string,
) {
  if (!ids.length) return new Map<string, { counts: Record<string, number>; mine: string[] }>();
  const { data } = await supabase
    .from("reactions")
    .select("target_id, emoji, user_id")
    .eq("target_type", targetType)
    .in("target_id", ids);
  const map = new Map<string, { counts: Record<string, number>; mine: string[] }>();
  for (const r of (data ?? []) as Array<{ target_id: string; emoji: string; user_id: string }>) {
    const entry = map.get(r.target_id) ?? { counts: {}, mine: [] };
    entry.counts[r.emoji] = (entry.counts[r.emoji] ?? 0) + 1;
    if (r.user_id === userId) entry.mine.push(r.emoji);
    map.set(r.target_id, entry);
  }
  return map;
}

/* ==================== FORUM ==================== */

export const listForumPosts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { page?: number } | undefined) => ({ page: input?.page ?? 0 }))
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const from = Math.max(0, data.page) * PAGE;
    const { data: posts } = await context.supabase
      .from("forum_posts")
      .select("id, user_id, content, is_hidden, reply_count, created_at")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    const rows = (posts ?? []) as Array<{
      id: string;
      user_id: string;
      content: string;
      is_hidden: boolean;
      reply_count: number;
      created_at: string;
    }>;
    const withAuthors = await attachAuthors(context.supabase, rows);
    const reactions = await attachReactions(
      context.supabase,
      "forum_post",
      rows.map((r) => r.id),
      context.userId,
    );
    return {
      items: withAuthors.map((p) => ({
        ...p,
        reactions: reactions.get(p.id) ?? { counts: {}, mine: [] },
      })),
      hasMore: rows.length === PAGE,
      meId: context.userId,
    };
  });

export const createForumPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { content: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const content = cleanText(data.content, "Post");
    const { data: row, error } = await context.supabase
      .from("forum_posts")
      .insert({ user_id: context.userId, content })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not publish your post");
    await moderate(context.supabase, context.userId, content, "forum_post", row.id);
    return { id: row.id as string };
  });

export const deleteForumPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const id = assertUuid(data.id, "post id");
    const { error } = await context.supabase.from("forum_posts").delete().eq("id", id);
    if (error) throw new Error("Could not delete post");
    return { ok: true };
  });

export const listForumReplies = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { postId: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const postId = assertUuid(data.postId, "post id");
    const { data: replies } = await context.supabase
      .from("forum_replies")
      .select("id, user_id, content, created_at")
      .eq("post_id", postId)
      .order("created_at", { ascending: true });
    const rows = (replies ?? []) as Array<{
      id: string;
      user_id: string;
      content: string;
      created_at: string;
    }>;
    const withAuthors = await attachAuthors(context.supabase, rows);
    const reactions = await attachReactions(
      context.supabase,
      "forum_reply",
      rows.map((r) => r.id),
      context.userId,
    );
    return withAuthors.map((r) => ({
      ...r,
      reactions: reactions.get(r.id) ?? { counts: {}, mine: [] },
    }));
  });

export const createForumReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { postId: string; content: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const postId = assertUuid(data.postId, "post id");
    const content = cleanText(data.content, "Reply");
    const { data: row, error } = await context.supabase
      .from("forum_replies")
      .insert({ post_id: postId, user_id: context.userId, content })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not post your reply");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: post } = await supabaseAdmin
      .from("forum_posts")
      .select("user_id")
      .eq("id", postId)
      .maybeSingle();
    const ownerId = (post as { user_id?: string } | null)?.user_id;
    if (ownerId && ownerId !== context.userId) {
      await supabaseAdmin.from("notifications").insert({
        user_id: ownerId,
        title: "New reply",
        message: "Someone replied to your forum post.",
        type: "forum",
      });
    }
    await moderate(context.supabase, context.userId, content, "forum_reply", row.id);
    return { id: row.id as string };
  });

export const deleteForumReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const id = assertUuid(data.id, "reply id");
    const { error } = await context.supabase.from("forum_replies").delete().eq("id", id);
    if (error) throw new Error("Could not delete reply");
    return { ok: true };
  });

/* ==================== REACTIONS & REPORTS ==================== */

export const toggleReaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { targetType: string; targetId: string; emoji: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const allowed = ["forum_post", "forum_reply", "community_message"];
    if (!allowed.includes(data.targetType)) throw new Error("Invalid target");
    const targetId = assertUuid(data.targetId, "target id");
    const emoji = String(data.emoji ?? "").slice(0, 8);
    if (!emoji) throw new Error("Invalid reaction");

    const { data: existing } = await context.supabase
      .from("reactions")
      .select("id")
      .eq("target_type", data.targetType)
      .eq("target_id", targetId)
      .eq("user_id", context.userId)
      .eq("emoji", emoji)
      .maybeSingle();

    if (existing) {
      await context.supabase.from("reactions").delete().eq("id", (existing as { id: string }).id);
      return { reacted: false };
    }
    const { error } = await context.supabase.from("reactions").insert({
      target_type: data.targetType,
      target_id: targetId,
      user_id: context.userId,
      emoji,
    });
    if (error) throw new Error("Could not react");
    return { reacted: true };
  });

export const reportContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { targetType: string; targetId: string; reason: string; details?: string }) => input,
  )
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const allowed = [
      "forum_post",
      "forum_reply",
      "community_message",
      "dm_message",
      "user",
      "community",
    ];
    if (!allowed.includes(data.targetType)) throw new Error("Invalid target");
    const targetId = assertUuid(data.targetId, "target id");
    const reason = cleanText(data.reason, "Reason").slice(0, 200);
    const { error } = await context.supabase.from("content_reports").insert({
      reporter_id: context.userId,
      target_type: data.targetType,
      target_id: targetId,
      reason,
      details: data.details ? String(data.details).slice(0, 1000) : null,
    });
    if (error) throw new Error("Could not send report");
    return { ok: true };
  });

/* ==================== COMMUNITIES ==================== */

export const listCommunities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { search?: string } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    let query = context.supabase
      .from("communities")
      .select("id, name, description, image_path, is_private, owner_id, member_count, created_at")
      .eq("is_disabled", false)
      .order("member_count", { ascending: false })
      .limit(60);
    if (data.search) query = query.ilike("name", `%${String(data.search).slice(0, 60)}%`);
    const { data: rows } = await query;

    const { data: mine } = await context.supabase
      .from("community_members")
      .select("community_id, role")
      .eq("user_id", context.userId);
    const roleMap = new Map(
      ((mine ?? []) as Array<{ community_id: string; role: string }>).map((m) => [
        m.community_id,
        m.role,
      ]),
    );
    type CommunityRow = {
      id: string;
      name: string;
      description: string | null;
      image_path: string | null;
      is_private: boolean;
      owner_id: string;
      member_count: number;
      created_at: string;
    };
    return ((rows ?? []) as CommunityRow[]).map((c) => ({
      ...c,
      myRole: roleMap.get(c.id) ?? null,
    }));
  });

export const createCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { name: string; description?: string; isPrivate?: boolean; imagePath?: string }) =>
      input,
  )
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const name = cleanText(data.name, "Name").slice(0, 80);
    const inviteCode = crypto.randomUUID().replace(/-/g, "").slice(0, 18);
    const { data: row, error } = await context.supabase
      .from("communities")
      .insert({
        name,
        description: data.description ? String(data.description).slice(0, 500) : null,
        is_private: Boolean(data.isPrivate),
        image_path: data.imagePath ?? null,
        owner_id: context.userId,
        invite_code: inviteCode,
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not create the group");
    await context.supabase
      .from("community_members")
      .insert({ community_id: row.id, user_id: context.userId, role: "owner" });
    return { id: row.id as string };
  });

/** Group settings — owner/admin/moderator only (enforced by row-level security). */
export const updateCommunitySettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      name?: string;
      description?: string;
      isPrivate?: boolean;
      isLocked?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch["name"] = cleanText(data.name, "Name").slice(0, 80);
    if (data.description !== undefined)
      patch["description"] = String(data.description).slice(0, 500);
    if (data.isPrivate !== undefined) patch["is_private"] = Boolean(data.isPrivate);
    if (data.isLocked !== undefined) patch["is_locked"] = Boolean(data.isLocked);
    if (!Object.keys(patch).length) return { ok: true };
    const { error } = await context.supabase
      .from("communities")
      .update(patch as never)
      .eq("id", id);
    if (error) throw new Error("Only group admins can change these settings");
    return { ok: true };
  });

/** Delete a whole group — owner or site administrator only. */
export const deleteCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const { error, count } = await context.supabase
      .from("communities")
      .delete({ count: "exact" })
      .eq("id", id);
    if (error || !count) throw new Error("Only the group owner can delete this group");
    return { ok: true };
  });

/** Join through a shared invite link / QR code. */
export const joinByInviteCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { code: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const code = String(data.code ?? "").trim().toLowerCase();
    if (!/^[a-z0-9]{6,40}$/.test(code)) throw new Error("That invite link is not valid");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: community } = await supabaseAdmin
      .from("communities")
      .select("id, is_disabled")
      .eq("invite_code", code)
      .maybeSingle();
    if (!community || (community as { is_disabled: boolean }).is_disabled)
      throw new Error("That invite link is no longer active");
    const id = (community as { id: string }).id;
    const { data: existing } = await supabaseAdmin
      .from("community_members")
      .select("id")
      .eq("community_id", id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!existing) {
      await supabaseAdmin
        .from("community_members")
        .insert({ community_id: id, user_id: context.userId, role: "member" });
    }
    return { id };
  });

/** Clear my own copy of a group chat (other members keep theirs). */
export const clearMyGroupChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const id = assertUuid(data.id, "group id");
    const { error } = await context.supabase
      .from("community_members")
      .update({ cleared_at: new Date().toISOString() } as never)
      .eq("community_id", id)
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not clear this chat");
    return { ok: true };
  });

/** Short-lived upload slot for a group attachment (image, video or document). */
export const createGroupUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; fileName: string; mime: string; size: number }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const size = Number(data.size ?? 0);
    if (!Number.isFinite(size) || size <= 0 || size > 100 * 1024 * 1024)
      throw new Error("Files must be smaller than 100 MB");
    const mime = String(data.mime ?? "");
    const kind = mime.startsWith("image/")
      ? "image"
      : mime.startsWith("video/")
        ? "video"
        : mime.startsWith("audio/")
          ? "audio"
          : "document";
    const allowed =
      kind !== "document" ||
      [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/plain",
      ].includes(mime);
    if (!allowed) throw new Error("That file type is not allowed");

    // membership + mute + lock are enforced when the message row is inserted
    const { data: member } = await context.supabase
      .from("community_members")
      .select("id")
      .eq("community_id", id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!member) throw new Error("Join this group to share files");

    const ext = (String(data.fileName ?? "").split(".").pop() ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8);
    const path = `${id}/${context.userId}/${crypto.randomUUID()}${ext ? "." + ext : ""}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("community-media")
      .createSignedUploadUrl(path);
    if (error || !signed) throw new Error("Upload is unavailable right now");
    return { path, kind, token: signed.token, signedUrl: signed.signedUrl };
  });

/** Fresh signed link for a group attachment (members only). */
export const getGroupAttachmentUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string }) => input)
  .handler(async ({ data, context }) => {
    const messageId = assertUuid(data.messageId, "message id");
    const { data: row } = await context.supabase
      .from("community_messages")
      .select("attachment_path, deleted_at")
      .eq("id", messageId)
      .maybeSingle();
    const message = row as { attachment_path: string | null; deleted_at: string | null } | null;
    if (!message?.attachment_path || message.deleted_at) return { url: null };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed } = await supabaseAdmin.storage
      .from("community-media")
      .createSignedUrl(message.attachment_path, 3600);
    return { url: signed?.signedUrl ?? null };
  });


export const getCommunity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const { data: community } = await context.supabase
      .from("communities")
      .select(
        "id, name, description, image_path, is_private, is_locked, invite_code, owner_id, member_count, created_at",
      )
      .eq("id", id)
      .maybeSingle();
    if (!community) throw new Error("Group not found");

    const { data: me } = await context.supabase
      .from("community_members")
      .select("role, is_muted")
      .eq("community_id", id)
      .eq("user_id", context.userId)
      .maybeSingle();

    const membership = me as { role: string; is_muted: boolean } | null;
    type MemberRow = {
      id: string;
      user_id: string;
      role: string;
      is_muted: boolean;
      created_at: string;
      author: ProfileLite | null;
    };
    let members: MemberRow[] = [];
    if (membership) {
      const { data: rows } = await context.supabase
        .from("community_members")
        .select("id, user_id, role, is_muted, created_at")
        .eq("community_id", id)
        .order("created_at");
      members = await attachAuthors(
        context.supabase,
        (rows ?? []) as Array<Omit<MemberRow, "author">>,
      );
    }
    return { community, membership, members, meId: context.userId };
  });

export const joinCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const { data: community } = await context.supabase
      .from("communities")
      .select("id, is_private")
      .eq("id", id)
      .maybeSingle();
    if (!community) throw new Error("Group not found");
    if ((community as { is_private: boolean }).is_private) {
      const { data: invite } = await context.supabase
        .from("community_invites")
        .select("id")
        .eq("community_id", id)
        .eq("invited_user_id", context.userId)
        .eq("status", "pending")
        .maybeSingle();
      if (!invite) throw new Error("This group is private — you need an invite");
      await context.supabase
        .from("community_invites")
        .update({ status: "accepted" })
        .eq("id", (invite as { id: string }).id);
    }
    const { error } = await context.supabase
      .from("community_members")
      .insert({ community_id: id, user_id: context.userId, role: "member" });
    if (error) throw new Error("Could not join this group");
    return { ok: true };
  });

export const leaveCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const id = assertUuid(data.id, "group id");
    await context.supabase
      .from("community_members")
      .delete()
      .eq("community_id", id)
      .eq("user_id", context.userId);
    return { ok: true };
  });

export const inviteToCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; email: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const email = String(data.email ?? "").trim().toLowerCase();
    if (!email) throw new Error("Enter an email address");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: target } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name")
      .eq("email", email)
      .maybeSingle();
    if (!target) throw new Error("No member found with that email");
    const targetId = (target as { id: string }).id;

    const { error } = await context.supabase
      .from("community_invites")
      .insert({ community_id: id, invited_user_id: targetId, invited_by: context.userId });
    if (error) throw new Error("That person has already been invited");

    await supabaseAdmin.from("notifications").insert({
      user_id: targetId,
      title: "Group invitation",
      message: "You have been invited to join a LEVELUP group.",
      type: "community",
    });
    return { ok: true };
  });

export const setMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { memberId: string; role: string; isMuted?: boolean }) => input)
  .handler(async ({ data, context }) => {
    const memberId = assertUuid(data.memberId, "member id");
    const patch: Record<string, unknown> = {};
    if (data.role) {
      if (!["admin", "moderator", "member"].includes(data.role)) throw new Error("Invalid role");
      patch["role"] = data.role;
    }
    if (data.isMuted !== undefined) patch["is_muted"] = Boolean(data.isMuted);
    const { error } = await context.supabase
      .from("community_members")
      .update(patch as never)
      .eq("id", memberId);
    if (error) throw new Error("Could not update this member");
    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { memberId: string }) => input)
  .handler(async ({ data, context }) => {
    const memberId = assertUuid(data.memberId, "member id");
    const { error } = await context.supabase
      .from("community_members")
      .delete()
      .eq("id", memberId);
    if (error) throw new Error("Could not remove this member");
    return { ok: true };
  });

export const listCommunityMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; page?: number }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const from = Math.max(0, data.page ?? 0) * 30;

    const { data: meRow } = await context.supabase
      .from("community_members")
      .select("cleared_at")
      .eq("community_id", id)
      .eq("user_id", context.userId)
      .maybeSingle();
    const clearedAt = (meRow as { cleared_at: string | null } | null)?.cleared_at ?? null;

    let query = context.supabase
      .from("community_messages")
      .select(
        "id, user_id, content, parent_id, is_hidden, created_at, attachment_path, attachment_mime, attachment_name, attachment_kind, deleted_at",
      )
      .eq("community_id", id);
    if (clearedAt) query = query.gt("created_at", clearedAt);

    const { data: rows } = await query
      .order("created_at", { ascending: false })
      .range(from, from + 29);
    const list = (
      (rows ?? []) as Array<{
        id: string;
        user_id: string;
        content: string;
        parent_id: string | null;
        is_hidden: boolean;
        created_at: string;
        attachment_path: string | null;
        attachment_mime: string | null;
        attachment_name: string | null;
        attachment_kind: string | null;
        deleted_at: string | null;
      }>
    )
      .slice()
      .reverse()
      .map((m) =>
        m.deleted_at
          ? {
              ...m,
              content: "This message was deleted",
              attachment_path: null,
              attachment_mime: null,
              attachment_name: null,
              attachment_kind: null,
            }
          : m,
      );
    const withAuthors = await attachAuthors(context.supabase, list);
    const reactions = await attachReactions(
      context.supabase,
      "community_message",
      list.map((r) => r.id),
      context.userId,
    );
    return {
      items: withAuthors.map((m) => ({
        ...m,
        hasAttachment: Boolean(m.attachment_path),
        reactions: reactions.get(m.id) ?? { counts: {}, mine: [] },
      })),
      hasMore: (rows ?? []).length === 30,
    };
  });

export const sendCommunityMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      content: string;
      parentId?: string;
      attachmentPath?: string;
      attachmentMime?: string;
      attachmentName?: string;
      attachmentKind?: string;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const hasFile = Boolean(data.attachmentPath);
    const content = hasFile
      ? String(data.content ?? "").trim().slice(0, MAX_LEN)
      : cleanText(data.content);
    if (hasFile && !String(data.attachmentPath).startsWith(`${id}/${context.userId}/`))
      throw new Error("Invalid attachment");
    const { data: row, error } = await context.supabase
      .from("community_messages")
      .insert({
        community_id: id,
        user_id: context.userId,
        content,
        parent_id: data.parentId ? assertUuid(data.parentId, "reply id") : null,
        attachment_path: hasFile ? String(data.attachmentPath) : null,
        attachment_mime: hasFile ? String(data.attachmentMime ?? "").slice(0, 120) : null,
        attachment_name: hasFile ? String(data.attachmentName ?? "file").slice(0, 200) : null,
        attachment_kind: hasFile ? String(data.attachmentKind ?? "document").slice(0, 20) : null,
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("You cannot post in this group");
    if (content) await moderate(context.supabase, context.userId, content, "community_message", row.id);
    return { id: row.id as string };
  });

/**
 * Delete a message. "For me" hides it locally in the browser; this handles the
 * two server-side cases: the sender removing their own message, and a delete
 * for everyone by the sender or a group admin (kept as a tombstone).
 */
export const deleteCommunityMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; forAll?: boolean }) => input)
  .handler(async ({ data, context }) => {
    const id = assertUuid(data.id, "message id");
    if (data.forAll) {
      const { error, count } = await context.supabase
        .from("community_messages")
        .update({
          deleted_at: new Date().toISOString(),
          deleted_by: context.userId,
          content: "",
          attachment_path: null,
        } as never, { count: "exact" })
        .eq("id", id);
      if (error || !count) throw new Error("Could not delete this message");
      return { ok: true };
    }
    const { error } = await context.supabase.from("community_messages").delete().eq("id", id);
    if (error) throw new Error("Could not delete this message");
    return { ok: true };
  });

/* ==================== GROUP CALLS (browser to browser) ==================== */

export type CallPayload = {
  type: string;
  sdp?: string;
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
};

export const startGroupCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; kind: "audio" | "video" }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const id = assertUuid(data.id, "group id");
    const kind = data.kind === "audio" ? "audio" : "video";
    const { data: active } = await context.supabase
      .from("community_calls")
      .select("id, kind, started_by")
      .eq("community_id", id)
      .eq("status", "active")
      .maybeSingle();
    if (active) return active as { id: string; kind: string; started_by: string };
    const { data: row, error } = await context.supabase
      .from("community_calls")
      .insert({ community_id: id, started_by: context.userId, kind })
      .select("id, kind, started_by")
      .single();
    if (error || !row) throw new Error("Could not start the call");
    return row as { id: string; kind: string; started_by: string };
  });

export const getActiveGroupCall = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const id = assertUuid(data.id, "group id");
    const { data: row } = await context.supabase
      .from("community_calls")
      .select("id, kind, started_by, created_at")
      .eq("community_id", id)
      .eq("status", "active")
      .maybeSingle();
    return (row as { id: string; kind: string; started_by: string } | null) ?? null;
  });

export const endGroupCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { callId: string }) => input)
  .handler(async ({ data, context }) => {
    const callId = assertUuid(data.callId, "call id");
    await context.supabase
      .from("community_calls")
      .update({ status: "ended", ended_at: new Date().toISOString() } as never)
      .eq("id", callId);
    return { ok: true };
  });

export const sendCallSignal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { callId: string; toUser?: string; payload: CallPayload }) => input)
  .handler(async ({ data, context }) => {
    const callId = assertUuid(data.callId, "call id");
    const { error } = await context.supabase.from("call_signals").insert({
      call_id: callId,
      from_user: context.userId,
      to_user: data.toUser ? assertUuid(data.toUser, "user id") : null,
      payload: (data.payload ?? {}) as never,
    });
    if (error) throw new Error("Call signalling failed");
    return { ok: true };
  });

export const pollCallSignals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { callId: string; since?: string }) => input)
  .handler(async ({ data, context }) => {
    const callId = assertUuid(data.callId, "call id");
    let query = context.supabase
      .from("call_signals")
      .select("id, from_user, to_user, payload, created_at")
      .eq("call_id", callId)
      .neq("from_user", context.userId);
    if (data.since) query = query.gt("created_at", data.since);
    const { data: rows } = await query.order("created_at").limit(100);
    return (rows ?? []) as Array<{
      id: string;
      from_user: string;
      to_user: string | null;
      payload: CallPayload;
      created_at: string;
    }>;
  });


/* ==================== DIRECT MESSAGES (EMAIL) ==================== */

type DmProfileLite = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  levelup_email?: string | null;
};

export const listDmThreads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const { data: threads } = await context.supabase
      .from("dm_threads")
      .select("id, user_a, user_b, last_message_at")
      .order("last_message_at", { ascending: false })
      .limit(50);
    const rows = (threads ?? []) as Array<{
      id: string;
      user_a: string;
      user_b: string;
      last_message_at: string;
    }>;
    const others = rows.map((t) => (t.user_a === context.userId ? t.user_b : t.user_a));
    const { data: profiles } = others.length
      ? await context.supabase
          .from("profiles")
          .select("id, full_name, avatar_url, levelup_email")
          .in("id", others)
      : { data: [] as DmProfileLite[] };
    const map = new Map((profiles ?? []).map((p: DmProfileLite) => [p.id, p]));

    // unread counts per thread
    const { data: unreadRows } = rows.length
      ? await context.supabase
          .from("dm_messages")
          .select("thread_id")
          .in(
            "thread_id",
            rows.map((r) => r.id),
          )
          .neq("sender_id", context.userId)
          .is("read_at", null)
      : { data: [] as Array<{ thread_id: string }> };
    const unread = new Map<string, number>();
    for (const r of (unreadRows ?? []) as Array<{ thread_id: string }>) {
      unread.set(r.thread_id, (unread.get(r.thread_id) ?? 0) + 1);
    }

    const { data: blocks } = await context.supabase
      .from("user_blocks")
      .select("blocker_id, blocked_id");
    const blockRows = (blocks ?? []) as Array<{ blocker_id: string; blocked_id: string }>;

    return {
      meId: context.userId,
      items: rows.map((t) => {
        const otherId = t.user_a === context.userId ? t.user_b : t.user_a;
        return {
          ...t,
          other: map.get(otherId) ?? null,
          otherId,
          unread: unread.get(t.id) ?? 0,
          iBlockedThem: blockRows.some(
            (b) => b.blocker_id === context.userId && b.blocked_id === otherId,
          ),
          theyBlockedMe: blockRows.some(
            (b) => b.blocker_id === otherId && b.blocked_id === context.userId,
          ),
        };
      }),
    };
  });

export const openDmThread = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { email?: string; userId?: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let otherId = data.userId ? assertUuid(data.userId, "user id") : "";
    if (!otherId) {
      const email = String(data.email ?? "").trim().toLowerCase();
      if (!email) throw new Error("Enter an address");
      const { data: target } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .or(`email.eq.${email},levelup_email.eq.${email}`)
        .maybeSingle();
      if (!target) throw new Error("No member found with that address");
      otherId = (target as { id: string }).id;
    }
    if (otherId === context.userId) throw new Error("You cannot message yourself");

    const { data: blocked } = await supabaseAdmin
      .from("user_blocks")
      .select("id")
      .or(
        `and(blocker_id.eq.${otherId},blocked_id.eq.${context.userId}),and(blocker_id.eq.${context.userId},blocked_id.eq.${otherId})`,
      )
      .maybeSingle();
    if (blocked) throw new Error("You cannot message this person");

    const [a, b] = [context.userId, otherId].sort();
    const { data: existing } = await context.supabase
      .from("dm_threads")
      .select("id")
      .eq("user_a", a!)
      .eq("user_b", b!)
      .maybeSingle();
    if (existing) return { id: (existing as { id: string }).id };

    const { data: row, error } = await context.supabase
      .from("dm_threads")
      .insert({ user_a: a!, user_b: b! })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not start this conversation");
    return { id: row.id as string };
  });

export const listDmMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { threadId: string }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const threadId = assertUuid(data.threadId, "thread id");
    const { data: rows } = await context.supabase
      .from("dm_messages")
      .select(
        "id, sender_id, content, created_at, read_at, attachment_path, attachment_mime, attachment_name, attachment_kind",
      )
      .eq("thread_id", threadId)
      .order("created_at", { ascending: true })
      .limit(200);
    await context.supabase
      .from("dm_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("thread_id", threadId)
      .neq("sender_id", context.userId)
      .is("read_at", null);

    const { data: thread } = await context.supabase
      .from("dm_threads")
      .select("user_a, user_b")
      .eq("id", threadId)
      .maybeSingle();
    const t = thread as { user_a: string; user_b: string } | null;
    const otherId = t ? (t.user_a === context.userId ? t.user_b : t.user_a) : null;
    let iBlockedThem = false;
    let theyBlockedMe = false;
    if (otherId) {
      const { data: blocks } = await context.supabase
        .from("user_blocks")
        .select("blocker_id, blocked_id");
      for (const b of (blocks ?? []) as Array<{ blocker_id: string; blocked_id: string }>) {
        if (b.blocker_id === context.userId && b.blocked_id === otherId) iBlockedThem = true;
        if (b.blocker_id === otherId && b.blocked_id === context.userId) theyBlockedMe = true;
      }
    }

    return {
      items: (rows ?? []).map((m) => ({
        ...m,
        hasAttachment: Boolean((m as { attachment_path: string | null }).attachment_path),
      })),
      meId: context.userId,
      otherId,
      iBlockedThem,
      theyBlockedMe,
    };
  });

const DM_DOC_MIMES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
  "application/zip",
];

/** Short-lived signed upload slot for an Email attachment. */
export const createDmUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { threadId: string; fileName: string; mime: string; size: number }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const threadId = assertUuid(data.threadId, "thread id");
    const size = Number(data.size ?? 0);
    if (!Number.isFinite(size) || size <= 0 || size > 100 * 1024 * 1024)
      throw new Error("Files must be smaller than 100 MB");
    const mime = String(data.mime ?? "");
    const kind = mime.startsWith("image/")
      ? "image"
      : mime.startsWith("video/")
        ? "video"
        : mime.startsWith("audio/")
          ? "audio"
          : "document";
    if (kind === "document" && !DM_DOC_MIMES.includes(mime))
      throw new Error("That file type is not allowed");

    // participant check (RLS-scoped read)
    const { data: thread } = await context.supabase
      .from("dm_threads")
      .select("id")
      .eq("id", threadId)
      .maybeSingle();
    if (!thread) throw new Error("Conversation not found");

    const ext = (String(data.fileName ?? "").split(".").pop() ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8);
    const path = `${threadId}/${context.userId}/${crypto.randomUUID()}${ext ? "." + ext : ""}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("dm-attachments")
      .createSignedUploadUrl(path);
    if (error || !signed) throw new Error("Upload is unavailable right now");
    return { path, kind, token: signed.token, signedUrl: signed.signedUrl };
  });

/** Fresh signed link for an Email attachment (participants only). */
export const getDmAttachmentUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string }) => input)
  .handler(async ({ data, context }) => {
    const messageId = assertUuid(data.messageId, "message id");
    const { data: row } = await context.supabase
      .from("dm_messages")
      .select("attachment_path")
      .eq("id", messageId)
      .maybeSingle();
    const message = row as { attachment_path: string | null } | null;
    if (!message?.attachment_path) return { url: null };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed } = await supabaseAdmin.storage
      .from("dm-attachments")
      .createSignedUrl(message.attachment_path, 3600);
    return { url: signed?.signedUrl ?? null };
  });

export const sendDmMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      threadId: string;
      content: string;
      attachmentPath?: string;
      attachmentMime?: string;
      attachmentName?: string;
      attachmentKind?: string;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const threadId = assertUuid(data.threadId, "thread id");
    const hasFile = Boolean(data.attachmentPath);
    const content = hasFile
      ? String(data.content ?? "").trim().slice(0, MAX_LEN)
      : cleanText(data.content);
    const attachmentPath = hasFile ? String(data.attachmentPath) : null;
    if (attachmentPath && !attachmentPath.startsWith(`${threadId}/${context.userId}/`))
      throw new Error("Invalid attachment");

    const { data: row, error } = await context.supabase
      .from("dm_messages")
      .insert({
        thread_id: threadId,
        sender_id: context.userId,
        content,
        attachment_path: attachmentPath,
        attachment_mime: hasFile ? String(data.attachmentMime ?? "") : null,
        attachment_name: hasFile ? String(data.attachmentName ?? "file").slice(0, 200) : null,
        attachment_kind: hasFile ? String(data.attachmentKind ?? "document") : null,
      })
      .select("id")
      .single();
    if (error || !row)
      throw new Error(
        "Could not send your message. You may have been blocked by this member.",
      );
    await context.supabase
      .from("dm_threads")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", threadId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: thread } = await supabaseAdmin
      .from("dm_threads")
      .select("user_a, user_b")
      .eq("id", threadId)
      .maybeSingle();
    const t = thread as { user_a: string; user_b: string } | null;
    const other = t ? (t.user_a === context.userId ? t.user_b : t.user_a) : null;
    if (other) {
      await supabaseAdmin.from("notifications").insert({
        user_id: other,
        title: "New Email message",
        message: hasFile ? "You received a file." : content.slice(0, 140),
        type: `email:${threadId}`,
      });
    }
    if (content) await moderate(context.supabase, context.userId, content, "dm_message", row.id);
    return { id: row.id as string };
  });

export const blockUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; unblock?: boolean }) => input)
  .handler(async ({ data, context }) => {
    const otherId = assertUuid(data.userId, "user id");
    if (data.unblock) {
      await context.supabase
        .from("user_blocks")
        .delete()
        .eq("blocker_id", context.userId)
        .eq("blocked_id", otherId);
      return { blocked: false };
    }
    await context.supabase
      .from("user_blocks")
      .insert({ blocker_id: context.userId, blocked_id: otherId });
    return { blocked: true };
  });

/* ==================== ONE-TO-ONE CALLS ==================== */

export type DmSignal = {
  type: "offer" | "answer" | "ice";
  sdp?: string;
  candidate?: unknown;
};

export const startDmCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { threadId: string; kind: "audio" | "video" }) => input)
  .handler(async ({ data, context }) => {
    await requireActiveProfile(context.supabase, context.userId);
    const threadId = assertUuid(data.threadId, "thread id");
    const { data: thread } = await context.supabase
      .from("dm_threads")
      .select("user_a, user_b")
      .eq("id", threadId)
      .maybeSingle();
    const t = thread as { user_a: string; user_b: string } | null;
    if (!t) throw new Error("Conversation not found");
    const callee = t.user_a === context.userId ? t.user_b : t.user_a;
    const { data: row, error } = await context.supabase
      .from("dm_calls")
      .insert({
        thread_id: threadId,
        caller_id: context.userId,
        callee_id: callee,
        kind: data.kind === "video" ? "video" : "audio",
        status: "ringing",
      })
      .select("id, kind, status, caller_id, callee_id")
      .single();
    if (error || !row) throw new Error("Could not start the call");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("notifications").insert({
      user_id: callee,
      title: data.kind === "video" ? "Incoming video call" : "Incoming audio call",
      message: "A member is calling you on LEVELUP Email.",
      type: `email:${threadId}`,
    });
    return row as { id: string; kind: string; status: string; caller_id: string; callee_id: string };
  });

export const getActiveDmCall = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { threadId: string }) => input)
  .handler(async ({ data, context }) => {
    const threadId = assertUuid(data.threadId, "thread id");
    const { data: rows } = await context.supabase
      .from("dm_calls")
      .select("id, kind, status, caller_id, callee_id, created_at")
      .eq("thread_id", threadId)
      .in("status", ["ringing", "connected"])
      .order("created_at", { ascending: false })
      .limit(1);
    const call = (rows ?? [])[0] as
      | {
          id: string;
          kind: string;
          status: string;
          caller_id: string;
          callee_id: string;
          created_at: string;
        }
      | undefined;
    // ringing calls older than 60s count as missed
    if (call && call.status === "ringing" && Date.now() - new Date(call.created_at).getTime() > 60_000) {
      await context.supabase
        .from("dm_calls")
        .update({ status: "missed", ended_at: new Date().toISOString() })
        .eq("id", call.id);
      return { call: null, meId: context.userId };
    }
    return { call: call ?? null, meId: context.userId };
  });

export const updateDmCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { callId: string; status: "connected" | "ended" | "declined" }) => input)
  .handler(async ({ data, context }) => {
    const callId = assertUuid(data.callId, "call id");
    const patch: Record<string, string> = { status: data.status };
    if (data.status === "connected") patch["answered_at"] = new Date().toISOString();
    else patch["ended_at"] = new Date().toISOString();
    await context.supabase.from("dm_calls").update(patch).eq("id", callId);
    return { ok: true };
  });

export const sendDmSignal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { callId: string; payload: DmSignal }) => input)
  .handler(async ({ data, context }) => {
    const callId = assertUuid(data.callId, "call id");
    await context.supabase.from("dm_call_signals").insert({
      call_id: callId,
      from_user: context.userId,
      payload: data.payload as unknown as Record<string, unknown>,
    });
    return { ok: true };
  });

export const pollDmSignals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { callId: string; since?: string }) => input)
  .handler(async ({ data, context }) => {
    const callId = assertUuid(data.callId, "call id");
    let query = context.supabase
      .from("dm_call_signals")
      .select("id, from_user, payload, created_at")
      .eq("call_id", callId);
    if (data.since) query = query.gt("created_at", data.since);
    const { data: rows } = await query.order("created_at").limit(200);
    return (rows ?? []) as Array<{
      id: string;
      from_user: string;
      payload: DmSignal;
      created_at: string;
    }>;
  });

/* ==================== ADMIN MODERATION ==================== */

export const adminListModeration = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { status?: string } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    let alerts = context.supabase
      .from("moderation_alerts")
      .select("id, source_type, source_id, user_id, severity, categories, detector, excerpt, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.status && data.status !== "all") alerts = alerts.eq("status", data.status);
    const { data: alertRows } = await alerts;
    const withAuthors = await attachAuthors(
      context.supabase,
      (alertRows ?? []) as Array<{ user_id: string }>,
    );

    const { data: reports } = await context.supabase
      .from("content_reports")
      .select("id, reporter_id, target_type, target_id, reason, details, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    const { data: logs } = await context.supabase
      .from("moderation_access_logs")
      .select("id, alert_id, admin_id, action, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    return { alerts: withAuthors, reports: reports ?? [], logs: logs ?? [] };
  });

export const adminReviewAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; status: string; note?: string }) => input)
  .handler(async ({ data, context }) => {
    const admin = await requireAdmin(context.supabase, context.userId);
    const id = assertUuid(data.id, "alert id");
    if (!["open", "reviewing", "actioned", "dismissed"].includes(data.status)) {
      throw new Error("Invalid status");
    }
    const { error } = await context.supabase
      .from("moderation_alerts")
      .update({
        status: data.status,
        reviewed_by: admin.id,
        reviewed_at: new Date().toISOString(),
        admin_note: data.note ? String(data.note).slice(0, 1000) : null,
      })
      .eq("id", id);
    if (error) throw new Error("Could not update this alert");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("moderation_access_logs")
      .insert({ alert_id: id, admin_id: admin.id, action: `review:${data.status}` });
    await logAudit(supabaseAdmin, admin.id, "moderation_review", "moderation_alert", id, {
      status: data.status,
    });
    return { ok: true };
  });

export const adminResolveReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; status: string; note?: string }) => input)
  .handler(async ({ data, context }) => {
    const admin = await requireAdmin(context.supabase, context.userId);
    const id = assertUuid(data.id, "report id");
    if (!["open", "reviewing", "actioned", "dismissed"].includes(data.status)) {
      throw new Error("Invalid status");
    }
    const { error } = await context.supabase
      .from("content_reports")
      .update({
        status: data.status,
        reviewed_by: admin.id,
        reviewed_at: new Date().toISOString(),
        admin_note: data.note ? String(data.note).slice(0, 1000) : null,
      })
      .eq("id", id);
    if (error) throw new Error("Could not update this report");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await logAudit(supabaseAdmin, admin.id, "report_review", "content_report", id, {
      status: data.status,
    });
    return { ok: true };
  });

export const adminModerationRules = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { data } = await context.supabase
      .from("moderation_rules")
      .select("id, pattern, category, severity, is_enabled, created_at")
      .order("created_at", { ascending: false });
    return data ?? [];
  });

export const adminSaveModerationRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id?: string;
      pattern?: string;
      category?: string;
      severity?: string;
      isEnabled?: boolean;
      remove?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const admin = await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (data.remove && data.id) {
      const id = assertUuid(data.id, "rule id");
      await context.supabase.from("moderation_rules").delete().eq("id", id);
      await logAudit(supabaseAdmin, admin.id, "moderation_rule_delete", "moderation_rule", id);
      return { ok: true };
    }
    if (data.id) {
      const id = assertUuid(data.id, "rule id");
      const patch: Record<string, unknown> = {};
      if (data.pattern) patch["pattern"] = String(data.pattern).slice(0, 200);
      if (data.category) patch["category"] = String(data.category).slice(0, 60);
      if (data.severity) patch["severity"] = data.severity;
      if (data.isEnabled !== undefined) patch["is_enabled"] = Boolean(data.isEnabled);
      await context.supabase.from("moderation_rules").update(patch as never).eq("id", id);
      await logAudit(supabaseAdmin, admin.id, "moderation_rule_update", "moderation_rule", id, patch);
      return { ok: true };
    }
    const pattern = cleanText(data.pattern, "Keyword").slice(0, 200);
    const { error } = await context.supabase.from("moderation_rules").insert({
      pattern,
      category: (data.category ?? "other_serious").slice(0, 60),
      severity: data.severity ?? "high",
      created_by: admin.id,
    });
    if (error) throw new Error("Could not save this rule");
    await logAudit(supabaseAdmin, admin.id, "moderation_rule_create", "moderation_rule", null, {
      pattern,
    });
    return { ok: true };
  });
