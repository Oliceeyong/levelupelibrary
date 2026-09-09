import { useEffect, useRef, useState } from "react";
import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Paperclip, Phone, Video as VideoIcon } from "lucide-react";
import {
  blockUser,
  createDmUploadUrl,
  getActiveDmCall,
  getDmAttachmentUrl,
  listDmMessages,
  listDmThreads,
  openDmThread,
  sendDmMessage,
  startDmCall,
  updateDmCall,
} from "@/lib/community.functions";
import { getMyProfile } from "@/lib/library.functions";
import { supabase } from "@/integrations/supabase/client";
import { DirectCall } from "@/components/community/DirectCall";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

type Search = { thread?: string };

export const Route = createFileRoute("/_authenticated/messages")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search["thread"] === "string" ? { thread: search["thread"] } : {},
  head: () => ({
    meta: [
      { title: "Email — LEVELUP E-Library" },
      {
        name: "description",
        content: "Send private LEVELUP Email messages, files and calls to other members.",
      },
      { property: "og:title", content: "Email — LEVELUP E-Library" },
      { property: "og:description", content: "Private member-to-member Email on LEVELUP." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EmailPage,
});

function EmailPage() {
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/_authenticated/messages" });
  const [active, setActive] = useState<string | null>(search.thread ?? null);
  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [inCall, setInCall] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const threadsFn = useServerFn(listDmThreads);
  const openFn = useServerFn(openDmThread);
  const messagesFn = useServerFn(listDmMessages);
  const sendFn = useServerFn(sendDmMessage);
  const blockFn = useServerFn(blockUser);
  const uploadFn = useServerFn(createDmUploadUrl);
  const attachmentFn = useServerFn(getDmAttachmentUrl);
  const profileFn = useServerFn(getMyProfile);
  const startCallFn = useServerFn(startDmCall);
  const activeCallFn = useServerFn(getActiveDmCall);
  const updateCallFn = useServerFn(updateDmCall);

  const profile = useQuery({ queryKey: ["my-profile"], queryFn: () => profileFn({}) });
  const threads = useQuery({
    queryKey: ["dm-threads"],
    queryFn: () => threadsFn({}),
    refetchInterval: 20_000,
  });
  const messages = useQuery({
    queryKey: ["dm-messages", active],
    queryFn: () => messagesFn({ data: { threadId: active! } }),
    enabled: Boolean(active),
    refetchInterval: 8000,
  });
  const call = useQuery({
    queryKey: ["dm-call", active],
    queryFn: () => activeCallFn({ data: { threadId: active! } }),
    enabled: Boolean(active),
    refetchInterval: 5000,
  });

  // Realtime: new messages arrive without refreshing
  useEffect(() => {
    const channel = supabase
      .channel("dm-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_messages" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["dm-messages"] });
        void queryClient.invalidateQueries({ queryKey: ["dm-threads"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_threads" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["dm-threads"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_calls" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["dm-call"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const start = useMutation({
    mutationFn: (email: string) => openFn({ data: { email } }),
    onSuccess: (res) => {
      setActive(res.id);
      void queryClient.invalidateQueries({ queryKey: ["dm-threads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const send = useMutation({
    mutationFn: (content: string) => sendFn({ data: { threadId: active!, content } }),
    onSuccess: () => {
      setDraft("");
      void queryClient.invalidateQueries({ queryKey: ["dm-messages", active] });
      void queryClient.invalidateQueries({ queryKey: ["dm-threads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const block = useMutation({
    mutationFn: (vars: { userId: string; unblock?: boolean }) =>
      blockFn({ data: vars.unblock ? { userId: vars.userId, unblock: true } : { userId: vars.userId } }),
    onSuccess: (res) => {
      toast.success(res.blocked ? "Member blocked" : "Member unblocked");
      void queryClient.invalidateQueries({ queryKey: ["dm-messages", active] });
      void queryClient.invalidateQueries({ queryKey: ["dm-threads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function handleFile(file: File) {
    if (!active) return;
    setUploading(true);
    try {
      const slot = await uploadFn({
        data: { threadId: active, fileName: file.name, mime: file.type, size: file.size },
      });
      const put = await fetch(slot.signedUrl, {
        method: "PUT",
        headers: { "content-type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!put.ok) throw new Error("Upload failed");
      await sendFn({
        data: {
          threadId: active,
          content: draft.trim(),
          attachmentPath: slot.path,
          attachmentMime: file.type,
          attachmentName: file.name,
          attachmentKind: slot.kind,
        },
      });
      setDraft("");
      void queryClient.invalidateQueries({ queryKey: ["dm-messages", active] });
    } catch (e) {
      toast.error((e as Error).message || "We could not send that file");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function openAttachment(messageId: string) {
    const res = await attachmentFn({ data: { messageId } });
    if (res.url) window.open(res.url, "_blank", "noopener");
    else toast.error("That file is no longer available");
  }

  async function beginCall(kind: "audio" | "video") {
    if (!active) return;
    try {
      await startCallFn({ data: { threadId: active, kind } });
      setInCall(true);
      void queryClient.invalidateQueries({ queryKey: ["dm-call", active] });
    } catch (e) {
      toast.error((e as Error).message || "Could not start the call");
    }
  }

  const current = threads.data?.items.find((t) => t.id === active);
  const blockedEither = Boolean(messages.data?.iBlockedThem || messages.data?.theyBlockedMe);
  const activeCall = call.data?.call ?? null;
  const meId = call.data?.meId;
  const isCaller = activeCall ? activeCall.caller_id === meId : false;
  const incoming = Boolean(activeCall && !isCaller && activeCall.status === "ringing" && !inCall);

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-bold md:text-3xl">Email</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Your LEVELUP address:{" "}
        <span className="font-semibold text-foreground">
          {profile.data?.levelup_email ?? "—"}
        </span>
        . This is an in-platform address for messaging other LEVELUP members; it does not send or
        receive mail from the public internet.
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Messages travel over an encrypted connection and are stored privately. Our safety systems
        still check messages for serious violations, so this is not absolute end-to-end encryption.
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
        <Input
          name="email"
          placeholder="Start a chat by LEVELUP or sign-up address"
          className="max-w-xs"
          required
        />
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
              className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${
                active === t.id ? "bg-primary/10 font-semibold" : "hover:bg-muted"
              }`}
            >
              <span className="min-w-0 flex-1 truncate">
                {t.other?.full_name ?? "Member"}
                <span className="block truncate text-[0.7rem] font-normal text-muted-foreground">
                  {t.other?.levelup_email ?? ""}
                </span>
              </span>
              {t.unread > 0 && <Badge className="shrink-0">{t.unread}</Badge>}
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
              <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
                <p className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {current?.other?.full_name ?? "Member"}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={blockedEither}
                  onClick={() => beginCall("audio")}
                  aria-label="Audio call"
                >
                  <Phone className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={blockedEither}
                  onClick={() => beginCall("video")}
                  aria-label="Video call"
                >
                  <VideoIcon className="h-4 w-4" />
                </Button>
                {messages.data?.otherId && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      block.mutate({
                        userId: messages.data!.otherId!,
                        ...(messages.data?.iBlockedThem ? { unblock: true } : {}),
                      })
                    }
                  >
                    {messages.data?.iBlockedThem ? "Unblock" : "Block"}
                  </Button>
                )}
              </div>

              {messages.data?.iBlockedThem && (
                <p className="mt-2 rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  You blocked this member. They cannot send you new messages.
                </p>
              )}
              {messages.data?.theyBlockedMe && (
                <p className="mt-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                  This member has blocked you, so new messages cannot be delivered.
                </p>
              )}

              {incoming && (
                <div className="mt-3 flex items-center gap-2 rounded-md bg-primary/10 px-3 py-2 text-sm">
                  <span className="flex-1">
                    Incoming {activeCall?.kind === "video" ? "video" : "audio"} call
                  </span>
                  <Button size="sm" onClick={() => setInCall(true)}>
                    Answer
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await updateCallFn({ data: { callId: activeCall!.id, status: "declined" } });
                      void queryClient.invalidateQueries({ queryKey: ["dm-call", active] });
                    }}
                  >
                    Decline
                  </Button>
                </div>
              )}

              {activeCall && inCall && (
                <DirectCall
                  callId={activeCall.id}
                  kind={activeCall.kind === "video" ? "video" : "audio"}
                  isCaller={isCaller}
                  peerName={current?.other?.full_name ?? "Member"}
                  status={activeCall.status}
                  onEnded={() => {
                    setInCall(false);
                    void queryClient.invalidateQueries({ queryKey: ["dm-call", active] });
                  }}
                />
              )}

              <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
                {messages.data?.items.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                      m.sender_id === messages.data?.meId ? "ml-auto bg-primary/10" : "bg-muted/60"
                    }`}
                  >
                    {m.content && <p className="whitespace-pre-wrap break-words">{m.content}</p>}
                    {m.hasAttachment && (
                      <button
                        onClick={() => openAttachment(m.id)}
                        className="mt-1 flex items-center gap-1.5 text-xs font-medium underline-offset-2 hover:underline"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        {m.attachment_name ?? "Attachment"}
                      </button>
                    )}
                    <p className="mt-1 text-[0.65rem] text-muted-foreground">
                      {new Date(m.created_at).toLocaleString()}
                      {m.sender_id === messages.data?.meId && (m.read_at ? " · Read" : " · Sent")}
                    </p>
                  </div>
                ))}
                {messages.data?.items.length === 0 && (
                  <p className="text-sm text-muted-foreground">No messages yet. Say hello.</p>
                )}
              </div>

              <form
                className="mt-3 flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) send.mutate(draft);
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFile(file);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={uploading || blockedEither}
                  onClick={() => fileRef.current?.click()}
                  aria-label="Attach a file"
                >
                  <Paperclip className="h-4 w-4" />
                </Button>
                <Textarea
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={blockedEither ? "Messaging is blocked" : "Message…"}
                  disabled={blockedEither}
                />
                <Button type="submit" disabled={send.isPending || !draft.trim() || blockedEither}>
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
