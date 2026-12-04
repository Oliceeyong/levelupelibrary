import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type ResourceCommentInput = { resourceId: string; content: string; parentId?: string | null };

async function getServices() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { assertUuid, HttpError, requireActiveProfile } = await import("./guards.server");
  return { supabaseAdmin, assertUuid, HttpError, requireActiveProfile };
}

export const listResourceDiscussion = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, assertUuid, HttpError, requireActiveProfile } = await getServices();
    const resourceId = assertUuid(data.resourceId, "resource id");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, is_published")
      .eq("id", resourceId)
      .maybeSingle();
    if (!resource || (!resource.is_published && profile.role !== "admin")) {
      throw new HttpError(404, "Resource not found");
    }

    const { data: rows, error } = await supabaseAdmin
      .from("resource_comments")
      .select(
        "id, resource_id, user_id, parent_id, content, is_hidden, edited_at, created_at, profiles:user_id(full_name, avatar_url)",
      )
      .eq("resource_id", resourceId)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw new HttpError(500, "Could not load the discussion");

    const visible = (rows ?? []).filter(
      (row: { is_hidden: boolean; user_id: string }) =>
        !row.is_hidden || row.user_id === context.userId || profile.role === "admin",
    );
    const commentIds = visible.map((row: { id: string }) => row.id);
    const [commentReactions, resourceReactions] = await Promise.all([
      commentIds.length
        ? supabaseAdmin
            .from("reactions")
            .select("target_id, user_id")
            .eq("target_type", "resource_comment")
            .in("target_id", commentIds)
        : Promise.resolve({ data: [], error: null }),
      supabaseAdmin
        .from("reactions")
        .select("user_id")
        .eq("target_type", "resource")
        .eq("target_id", resourceId),
    ]);

    const perComment = new Map<string, string[]>();
    for (const reaction of commentReactions.data ?? []) {
      const users = perComment.get(reaction.target_id) ?? [];
      users.push(reaction.user_id);
      perComment.set(reaction.target_id, users);
    }

    return {
      comments: visible.map((row: Record<string, unknown>) => {
        const users = perComment.get(String(row["id"])) ?? [];
        const author = row["profiles"] as {
          full_name?: string | null;
          avatar_url?: string | null;
        } | null;
        return {
          id: String(row["id"]),
          parentId: (row["parent_id"] as string | null) ?? null,
          content: String(row["content"]),
          authorName: author?.full_name || "LEVELUP member",
          createdAt: String(row["created_at"]),
          edited: Boolean(row["edited_at"]),
          isOwn: row["user_id"] === context.userId,
          isHidden: Boolean(row["is_hidden"]),
          reactionCount: users.length,
          reactedByMe: users.includes(context.userId),
        };
      }),
      resourceReactionCount: resourceReactions.data?.length ?? 0,
      resourceReactedByMe: (resourceReactions.data ?? []).some(
        (reaction: { user_id: string }) => reaction.user_id === context.userId,
      ),
    };
  });

export const createResourceComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: ResourceCommentInput) => input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, assertUuid, HttpError, requireActiveProfile } = await getServices();
    const resourceId = assertUuid(data.resourceId, "resource id");
    const content = String(data.content ?? "").trim();
    if (!content || content.length > 4000)
      throw new HttpError(400, "Comments must be 1–4000 characters");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, is_published")
      .eq("id", resourceId)
      .maybeSingle();
    if (!resource || (!resource.is_published && profile.role !== "admin")) {
      throw new HttpError(404, "Resource not found");
    }

    const parentId = data.parentId ? assertUuid(data.parentId, "parent comment id") : null;
    if (parentId) {
      const { data: parent } = await supabaseAdmin
        .from("resource_comments")
        .select("id, resource_id, is_hidden")
        .eq("id", parentId)
        .eq("resource_id", resourceId)
        .maybeSingle();
      if (!parent || parent.is_hidden) throw new HttpError(404, "Comment not found");
    }

    const { error } = await supabaseAdmin.from("resource_comments").insert({
      resource_id: resourceId,
      user_id: context.userId,
      parent_id: parentId,
      content,
    });
    if (error) throw new HttpError(500, "Could not post your comment");
    return { ok: true };
  });

export const editResourceComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { commentId: string; content: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, assertUuid, HttpError, requireActiveProfile } = await getServices();
    await requireActiveProfile(context.supabase, context.userId);
    const commentId = assertUuid(data.commentId, "comment id");
    const content = String(data.content ?? "").trim();
    if (!content || content.length > 4000)
      throw new HttpError(400, "Comments must be 1–4000 characters");
    const { error, count } = await supabaseAdmin
      .from("resource_comments")
      .update({ content, edited_at: new Date().toISOString() }, { count: "exact" })
      .eq("id", commentId)
      .eq("user_id", context.userId);
    if (error || count === 0) throw new HttpError(404, "Comment not found");
    return { ok: true };
  });

export const deleteResourceComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { commentId: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, assertUuid, HttpError, requireActiveProfile } = await getServices();
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const commentId = assertUuid(data.commentId, "comment id");
    const { data: comment } = await supabaseAdmin
      .from("resource_comments")
      .select("id, user_id")
      .eq("id", commentId)
      .maybeSingle();
    if (!comment || (comment.user_id !== context.userId && profile.role !== "admin")) {
      throw new HttpError(404, "Comment not found");
    }
    const { error } = await supabaseAdmin.from("resource_comments").delete().eq("id", commentId);
    if (error) throw new HttpError(500, "Could not delete the comment");
    return { ok: true };
  });

export const toggleResourceReaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { resourceId: string; commentId?: string | null }) => input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, assertUuid, HttpError, requireActiveProfile } = await getServices();
    const resourceId = assertUuid(data.resourceId, "resource id");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { data: resource } = await supabaseAdmin
      .from("resources")
      .select("id, is_published")
      .eq("id", resourceId)
      .maybeSingle();
    if (!resource || (!resource.is_published && profile.role !== "admin")) {
      throw new HttpError(404, "Resource not found");
    }

    const commentId = data.commentId ? assertUuid(data.commentId, "comment id") : null;
    const targetType = commentId ? "resource_comment" : "resource";
    const targetId = commentId ?? resourceId;
    if (commentId) {
      const { data: comment } = await supabaseAdmin
        .from("resource_comments")
        .select("id, resource_id, is_hidden, user_id")
        .eq("id", commentId)
        .eq("resource_id", resourceId)
        .maybeSingle();
      if (
        !comment ||
        (comment.is_hidden && comment.user_id !== context.userId && profile.role !== "admin")
      ) {
        throw new HttpError(404, "Comment not found");
      }
    }

    const { data: existing } = await supabaseAdmin
      .from("reactions")
      .select("id")
      .eq("target_type", targetType)
      .eq("target_id", targetId)
      .eq("user_id", context.userId)
      .eq("emoji", "like")
      .maybeSingle();
    if (existing) {
      const { error } = await supabaseAdmin.from("reactions").delete().eq("id", existing.id);
      if (error) throw new HttpError(500, "Could not update the reaction");
      return { reacted: false };
    }

    const { error } = await supabaseAdmin.from("reactions").insert({
      target_type: targetType,
      target_id: targetId,
      user_id: context.userId,
      emoji: "like",
    });
    if (error) throw new HttpError(500, "Could not update the reaction");
    return { reacted: true };
  });

export const reportResourceComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { commentId: string; details?: string }) => input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, assertUuid, HttpError, requireActiveProfile } = await getServices();
    await requireActiveProfile(context.supabase, context.userId);
    const commentId = assertUuid(data.commentId, "comment id");
    const { data: comment } = await supabaseAdmin
      .from("resource_comments")
      .select("id, is_hidden")
      .eq("id", commentId)
      .maybeSingle();
    if (!comment || comment.is_hidden) throw new HttpError(404, "Comment not found");
    const details = String(data.details ?? "")
      .trim()
      .slice(0, 1000);
    const { error } = await supabaseAdmin.from("content_reports").insert({
      reporter_id: context.userId,
      target_type: "resource_comment",
      target_id: commentId,
      reason: "inappropriate",
      details: details || null,
    });
    if (error) throw new HttpError(500, "Could not submit the report");
    return { ok: true };
  });
