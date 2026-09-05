import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Flag, MessageSquare, Trash2 } from "lucide-react";
import {
  createForumPost,
  createForumReply,
  deleteForumPost,
  deleteForumReply,
  listForumPosts,
  listForumReplies,
  reportContent,
  toggleReaction,
} from "@/lib/community.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

const EMOJIS = ["👍", "🎉", "💡", "❤️"];

export const Route = createFileRoute("/_authenticated/forum")({
  head: () => ({
    meta: [
      { title: "General Chat Forum — LEVELUP E-Library" },
      {
        name: "description",
        content:
          "Share ideas with the LEVELUP community: post, reply, react and report in the general chat forum.",
      },
      { property: "og:title", content: "General Chat Forum — LEVELUP E-Library" },
      { property: "og:description", content: "Post, reply and react with fellow LEVELUP members." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ForumPage,
});

function initials(name?: string | null) {
  return (name ?? "?")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function ForumPage() {
  const queryClient = useQueryClient();
  const [pages, setPages] = useState(1);
  const listFn = useServerFn(listForumPosts);
  const createFn = useServerFn(createForumPost);
  const [draft, setDraft] = useState("");

  const queries = useQuery({
    queryKey: ["forum-posts", pages],
    queryFn: async () => {
      const chunks = [];
      for (let p = 0; p < pages; p++) chunks.push(await listFn({ data: { page: p } }));
      return {
        items: chunks.flatMap((c) => c.items),
        hasMore: chunks[chunks.length - 1]?.hasMore ?? false,
        meId: chunks[0]?.meId ?? "",
      };
    },
  });

  const post = useMutation({
    mutationFn: (content: string) => createFn({ data: { content } }),
    onSuccess: () => {
      setDraft("");
      toast.success("Posted to the forum");
      queryClient.invalidateQueries({ queryKey: ["forum-posts"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not publish your post"),
  });

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold md:text-3xl">General Chat Forum</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Share a thought with every LEVELUP member. Be respectful — posts can be reported.
      </p>

      <form
        className="surface-panel mt-6 space-y-3 p-4 md:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) post.mutate(draft);
        }}
      >
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="What would you like to share?"
          rows={3}
          maxLength={4000}
        />
        <div className="flex justify-end">
          <Button type="submit" disabled={post.isPending || !draft.trim()}>
            {post.isPending ? "Posting…" : "Post"}
          </Button>
        </div>
      </form>

      <div className="mt-6 space-y-4">
        {queries.isLoading && <Skeleton className="h-40 w-full rounded-xl" />}
        {queries.data?.items.map((p) => (
          <PostCard key={p.id} post={p} meId={queries.data.meId} />
        ))}
        {queries.data && queries.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">No posts yet — start the conversation.</p>
        )}
        {queries.data?.hasMore && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => setPages((n) => n + 1)}>
              Load more
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

type Post = {
  id: string;
  user_id: string;
  content: string;
  reply_count: number;
  created_at: string;
  is_hidden?: boolean;
  author: { full_name: string | null; role?: string } | null;
  reactions: { counts: Record<string, number>; mine: string[] };
};

function PostCard({ post, meId }: { post: Post; meId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const reactFn = useServerFn(toggleReaction);
  const removeFn = useServerFn(deleteForumPost);
  const reportFn = useServerFn(reportContent);

  const react = useMutation({
    mutationFn: (emoji: string) =>
      reactFn({ data: { targetType: "forum_post", targetId: post.id, emoji } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["forum-posts"] }),
  });
  const remove = useMutation({
    mutationFn: () => removeFn({ data: { id: post.id } }),
    onSuccess: () => {
      toast.success("Post removed");
      queryClient.invalidateQueries({ queryKey: ["forum-posts"] });
    },
  });
  const report = useMutation({
    mutationFn: (reason: string) =>
      reportFn({ data: { targetType: "forum_post", targetId: post.id, reason } }),
    onSuccess: () => toast.success("Thanks — our team will review this post"),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <article className="surface-panel p-4 md:p-5">
      <header className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
          {initials(post.author?.full_name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{post.author?.full_name ?? "Member"}</p>
          <p className="text-xs text-muted-foreground">
            {new Date(post.created_at).toLocaleString()}
          </p>
        </div>
        {post.author?.role === "admin" && (
          <Badge variant="secondary" className="ml-auto">
            Admin
          </Badge>
        )}
      </header>

      <p className="mt-3 whitespace-pre-wrap break-words text-sm">{post.content}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {EMOJIS.map((emoji) => {
          const count = post.reactions.counts[emoji] ?? 0;
          const mine = post.reactions.mine.includes(emoji);
          return (
            <button
              key={emoji}
              onClick={() => react.mutate(emoji)}
              className={`rounded-full border px-2.5 py-1 text-xs transition ${
                mine ? "border-primary bg-primary/10" : "border-border hover:bg-muted"
              }`}
            >
              {emoji} {count > 0 ? count : ""}
            </button>
          );
        })}
        <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)}>
          <MessageSquare className="mr-1.5 h-4 w-4" />
          {post.reply_count} {post.reply_count === 1 ? "reply" : "replies"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            const reason = window.prompt("Why are you reporting this post?");
            if (reason) report.mutate(reason);
          }}
        >
          <Flag className="mr-1.5 h-4 w-4" />
          Report
        </Button>
        {post.user_id === meId && (
          <Button variant="ghost" size="sm" onClick={() => remove.mutate()}>
            <Trash2 className="mr-1.5 h-4 w-4" />
            Delete
          </Button>
        )}
      </div>

      {open && <Replies postId={post.id} meId={meId} />}
    </article>
  );
}

function Replies({ postId, meId }: { postId: string; meId: string }) {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listForumReplies);
  const replyFn = useServerFn(createForumReply);
  const removeFn = useServerFn(deleteForumReply);
  const [draft, setDraft] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["forum-replies", postId],
    queryFn: () => listFn({ data: { postId } }),
  });

  const send = useMutation({
    mutationFn: (content: string) => replyFn({ data: { postId, content } }),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: ["forum-replies", postId] });
      queryClient.invalidateQueries({ queryKey: ["forum-posts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeFn({ data: { id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["forum-replies", postId] });
      queryClient.invalidateQueries({ queryKey: ["forum-posts"] });
    },
  });

  return (
    <div className="mt-4 space-y-3 border-t border-border pt-4">
      {isLoading && <Skeleton className="h-12 w-full rounded-md" />}
      {data?.map((r) => (
        <div key={r.id} className="rounded-md bg-muted/50 p-3">
          <p className="text-xs font-semibold">
            {r.author?.full_name ?? "Member"}{" "}
            <span className="font-normal text-muted-foreground">
              · {new Date(r.created_at).toLocaleString()}
            </span>
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">{r.content}</p>
          {r.user_id === meId && (
            <button
              className="mt-1 text-xs text-muted-foreground underline"
              onClick={() => remove.mutate(r.id)}
            >
              Delete
            </button>
          )}
        </div>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) send.mutate(draft);
        }}
      >
        <Textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a reply…"
        />
        <Button type="submit" size="sm" disabled={send.isPending || !draft.trim()}>
          Reply
        </Button>
      </form>
    </div>
  );
}
