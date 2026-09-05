import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  blockUser,
  listDmMessages,
  listDmThreads,
  openDmThread,
  sendDmMessage,
} from "@/lib/community.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/messages")({
  head: () => ({
    meta: [
      { title: "Private messages — LEVELUP E-Library" },
      {
        name: "description",
        content: "Send private one-to-one messages to other LEVELUP members.",
      },
      { property: "og:title", content: "Private messages — LEVELUP E-Library" },
      { property: "og:description", content: "One-to-one messaging for LEVELUP members." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MessagesPage,
});

function MessagesPage() {
  const queryClient = useQueryClient();
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const threadsFn = useServerFn(listDmThreads);
  const openFn = useServerFn(openDmThread);
  const messagesFn = useServerFn(listDmMessages);
  const sendFn = useServerFn(sendDmMessage);
  const blockFn = useServerFn(blockUser);

  const threads = useQuery({ queryKey: ["dm-threads"], queryFn: () => threadsFn({}) });
  const messages = useQuery({
    queryKey: ["dm-messages", active],
    queryFn: () => messagesFn({ data: { threadId: active! } }),
    enabled: Boolean(active),
    refetchInterval: 6000,
  });

  const start = useMutation({
    mutationFn: (email: string) => openFn({ data: { email } }),
    onSuccess: (res) => {
      setActive(res.id);
      queryClient.invalidateQueries({ queryKey: ["dm-threads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const send = useMutation({
    mutationFn: (content: string) => sendFn({ data: { threadId: active!, content } }),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: ["dm-messages", active] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const block = useMutation({
    mutationFn: (userId: string) => blockFn({ data: { userId } }),
    onSuccess: () => toast.success("This member can no longer message you"),
    onError: (e: Error) => toast.error(e.message),
  });

  const current = threads.data?.items.find((t) => t.id === active);

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-bold md:text-3xl">Private messages</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Messages are sent over an encrypted connection and only you and the other member can read
        them in the app. Our safety systems still check messages for serious violations.
      </p>

      <form
        className="mt-6 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start.mutate(String(f.get("email") ?? ""));
          e.currentTarget.reset();
        }}
      >
        <Input name="email" type="email" placeholder="Start a chat by member email" className="max-w-xs" required />
        <Button type="submit" disabled={start.isPending}>
          Start chat
        </Button>
      </form>

      <div className="mt-6 grid gap-4 md:grid-cols-[16rem_1fr]">
        <aside className="surface-panel max-h-[60vh] overflow-y-auto p-2">
          {threads.isLoading && <Skeleton className="h-24 w-full rounded-md" />}
          {threads.data?.items.map((t) => (
            <button
              key={t.id}
              onClick={() => setActive(t.id)}
              className={`block w-full truncate rounded-md px-3 py-2 text-left text-sm ${
                active === t.id ? "bg-primary/10 font-semibold" : "hover:bg-muted"
              }`}
            >
              {t.other?.full_name ?? "Member"}
            </button>
          ))}
          {threads.data?.items.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">No conversations yet.</p>
          )}
        </aside>

        <section className="surface-panel flex min-h-[40vh] flex-col p-4">
          {!active ? (
            <p className="text-sm text-muted-foreground">Choose a conversation to start reading.</p>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-border pb-2">
                <p className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {current?.other?.full_name ?? "Member"}
                </p>
                {current?.other?.id && (
                  <Button size="sm" variant="ghost" onClick={() => block.mutate(current.other!.id)}>
                    Block
                  </Button>
                )}
              </div>
              <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
                {messages.data?.items.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                      m.sender_id === messages.data?.meId
                        ? "ml-auto bg-primary/10"
                        : "bg-muted/60"
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    <p className="mt-1 text-[0.65rem] text-muted-foreground">
                      {new Date(m.created_at).toLocaleTimeString()}
                    </p>
                  </div>
                ))}
              </div>
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) send.mutate(draft);
                }}
              >
                <Textarea
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Message…"
                />
                <Button type="submit" disabled={send.isPending || !draft.trim()}>
                  Send
                </Button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
