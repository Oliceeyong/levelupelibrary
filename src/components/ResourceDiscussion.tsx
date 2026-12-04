import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Flag, Heart, MessageCircle, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import {
  createResourceComment,
  deleteResourceComment,
  editResourceComment,
  listResourceDiscussion,
  reportResourceComment,
  toggleResourceReaction,
} from "@/lib/resource-comments.functions";

type Comment = {
  id: string;
  parentId: string | null;
  content: string;
  authorName: string;
  createdAt: string;
  edited: boolean;
  isOwn: boolean;
  isHidden: boolean;
  reactionCount: number;
  reactedByMe: boolean;
};

type Discussion = {
  comments: Comment[];
  resourceReactionCount: number;
  resourceReactedByMe: boolean;
};

export function ResourceDiscussion({ resourceId }: { resourceId: string }) {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listResourceDiscussion);
  const createFn = useServerFn(createResourceComment);
  const editFn = useServerFn(editResourceComment);
  const deleteFn = useServerFn(deleteResourceComment);
  const reactionFn = useServerFn(toggleResourceReaction);
  const reportFn = useServerFn(reportResourceComment);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const discussion = useQuery({
    queryKey: ["resource-discussion", resourceId],
    queryFn: () => listFn({ data: { resourceId } }) as Promise<Discussion>,
  });

  useEffect(() => {
    const channel = supabase
      .channel(`resource-discussion:${resourceId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "resource_comments",
          filter: `resource_id=eq.${resourceId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["resource-discussion", resourceId] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient, resourceId]);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["resource-discussion", resourceId] });
  const create = useMutation({
    mutationFn: (input: { content: string; parentId?: string }) =>
      createFn({ data: { resourceId, ...input } }),
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message || "Could not post your comment"),
  });
  const edit = useMutation({
    mutationFn: (input: { commentId: string; content: string }) => editFn({ data: input }),
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message || "Could not edit your comment"),
  });
  const remove = useMutation({
    mutationFn: (commentId: string) => deleteFn({ data: { commentId } }),
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message || "Could not delete your comment"),
  });
  const react = useMutation({
    mutationFn: (commentId?: string) =>
      reactionFn({ data: commentId ? { resourceId, commentId } : { resourceId } }),
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message || "Could not update the reaction"),
  });
  const report = useMutation({
    mutationFn: (commentId: string) => reportFn({ data: { commentId } }),
    onSuccess: () => toast.success("Thank you. The comment was reported for review."),
    onError: (error: Error) => toast.error(error.message || "Could not report the comment"),
  });

  const comments = discussion.data?.comments ?? [];
  const roots = comments.filter((comment) => comment.parentId === null);
  const replies = (parentId: string) => comments.filter((comment) => comment.parentId === parentId);

  function CommentCard({ comment, isReply = false }: { comment: Comment; isReply?: boolean }) {
    const children = replies(comment.id);
    return (
      <li className={isReply ? "border-l border-border pl-4" : ""}>
        <article className="surface-panel p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{comment.authorName}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(comment.createdAt).toLocaleString()}
                {comment.edited ? " · edited" : ""}
              </p>
            </div>
            {comment.isHidden && (
              <span className="text-xs text-muted-foreground">Hidden from others</span>
            )}
          </div>
          {editingId === comment.id ? (
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                edit.mutate(
                  { commentId: comment.id, content: editDraft.trim() },
                  {
                    onSuccess: () => {
                      setEditingId(null);
                      setEditDraft("");
                    },
                  },
                );
              }}
            >
              <Textarea
                value={editDraft}
                onChange={(event) => setEditDraft(event.target.value)}
                maxLength={4000}
                required
                aria-label="Edit comment"
              />
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={edit.isPending}>
                  Save edit
                </Button>
                <Button size="sm" type="button" variant="ghost" onClick={() => setEditingId(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{comment.content}</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={comment.reactedByMe}
              onClick={() => react.mutate(comment.id)}
              disabled={react.isPending}
            >
              <Heart data-icon="inline-start" /> {comment.reactionCount}
            </Button>
            {!isReply && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setReplyTo(replyTo === comment.id ? null : comment.id);
                  setReplyDraft("");
                }}
              >
                <MessageCircle data-icon="inline-start" /> Reply
              </Button>
            )}
            {comment.isOwn && editingId !== comment.id && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditingId(comment.id);
                  setEditDraft(comment.content);
                }}
              >
                <Pencil data-icon="inline-start" /> Edit
              </Button>
            )}
            {(comment.isOwn || discussion.data) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => report.mutate(comment.id)}
                disabled={report.isPending}
              >
                <Flag data-icon="inline-start" /> Report
              </Button>
            )}
            {comment.isOwn && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => remove.mutate(comment.id)}
                disabled={remove.isPending}
              >
                <Trash2 data-icon="inline-start" /> Delete
              </Button>
            )}
          </div>
          {replyTo === comment.id && (
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const content = replyDraft.trim();
                if (!content) return;
                create.mutate(
                  { content, parentId: comment.id },
                  {
                    onSuccess: () => {
                      setReplyTo(null);
                      setReplyDraft("");
                    },
                  },
                );
              }}
            >
              <Textarea
                value={replyDraft}
                onChange={(event) => setReplyDraft(event.target.value)}
                maxLength={4000}
                required
                aria-label="Write a reply"
                placeholder="Write a reply"
              />
              <Button size="sm" type="submit" disabled={create.isPending}>
                Post reply
              </Button>
            </form>
          )}
        </article>
        {children.length > 0 && (
          <ul className="mt-3 flex flex-col gap-3">
            {children.map((child) => (
              <CommentCard key={child.id} comment={child} isReply />
            ))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <section
      className="mt-8 border-t border-border pt-6"
      aria-labelledby="resource-discussion-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="resource-discussion-heading" className="text-base font-semibold">
            SHARE YOUR THOUGHTS
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Join the discussion with a comment or reply.
          </p>
        </div>
        <Button
          variant="outline"
          aria-pressed={discussion.data?.resourceReactedByMe ?? false}
          onClick={() => react.mutate(undefined)}
          disabled={react.isPending}
        >
          <Heart data-icon="inline-start" /> {discussion.data?.resourceReactionCount ?? 0} reactions
        </Button>
      </div>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const content = draft.trim();
          if (!content) return;
          create.mutate({ content }, { onSuccess: () => setDraft("") });
        }}
      >
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={4000}
          required
          aria-label="Share your thoughts"
          placeholder="Share your thoughts"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">{draft.length}/4000 characters</span>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Posting…" : "Post comment"}
          </Button>
        </div>
      </form>
      {discussion.isLoading ? (
        <p className="mt-5 text-sm text-muted-foreground" role="status">
          Loading discussion…
        </p>
      ) : discussion.isError ? (
        <p className="mt-5 text-sm text-muted-foreground" role="alert">
          The discussion is temporarily unavailable.
        </p>
      ) : roots.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">
          No comments yet. Start the conversation.
        </p>
      ) : (
        <ul className="mt-5 flex flex-col gap-3">
          {roots.map((comment) => (
            <CommentCard key={comment.id} comment={comment} />
          ))}
        </ul>
      )}
    </section>
  );
}
