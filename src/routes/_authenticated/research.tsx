import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Image as ImageIcon,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  createConversation,
  deleteConversation,
  getAiStatus,
  getConversation,
  listConversations,
  renameConversation,
} from "@/lib/ai.functions";
import { cancelVideoJob, getMediaCapabilities } from "@/lib/media.functions";
import { Markdown } from "@/components/ai/Markdown";
import { MediaMessage } from "@/components/ai/MediaMessage";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/research")({
  head: () => ({
    meta: [
      { title: "LEVELUP AI Research Assistant — LEVELUP E-Library" },
      {
        name: "description",
        content:
          "Ask questions, explore ideas and understand difficult concepts with the LEVELUP AI research assistant.",
      },
      { property: "og:title", content: "LEVELUP AI Research Assistant" },
      {
        property: "og:description",
        content: "Your intelligent research and learning assistant inside LEVELUP E-Library.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResearchPage,
});

type Msg = { id: string; role: string; content: string };

const SUGGESTIONS = [
  "Explain a difficult concept to me",
  "Help me develop a research topic",
  "Summarize this text",
  "Generate research questions",
  "Explain this topic like I'm a beginner",
  "Help me understand a scientific concept",
];

function ResearchPage() {
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [streaming, setStreaming] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [mode, setMode] = useState<"chat" | "image" | "video">("chat");
  const [imageRatio, setImageRatio] = useState("1:1");
  const [imageQuality, setImageQuality] = useState("low");
  const [imageCount, setImageCount] = useState(1);
  const [videoSeconds, setVideoSeconds] = useState(8);
  const [videoQuality, setVideoQuality] = useState("720p");
  const [videoAspect, setVideoAspect] = useState("16:9");
  const [mediaStatus, setMediaStatus] = useState<string | null>(null);
  const [videoJob, setVideoJob] = useState<{ id: string; progress: number; status: string } | null>(
    null,
  );
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const listFn = useServerFn(listConversations);
  const createFn = useServerFn(createConversation);
  const getFn = useServerFn(getConversation);
  const renameFn = useServerFn(renameConversation);
  const deleteFn = useServerFn(deleteConversation);
  const statusFn = useServerFn(getAiStatus);
  const capsFn = useServerFn(getMediaCapabilities);
  const cancelJobFn = useServerFn(cancelVideoJob);

  const conversations = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: () => listFn({}),
  });

  const status = useQuery({ queryKey: ["ai-status"], queryFn: () => statusFn({}) });
  const caps = useQuery({ queryKey: ["ai-media-caps"], queryFn: () => capsFn({}) });


  const thread = useQuery({
    queryKey: ["ai-thread", activeId],
    queryFn: () => getFn({ data: { conversationId: activeId! } }),
    enabled: Boolean(activeId),
  });

  const messages = ((thread.data?.messages ?? []) as Msg[]).filter((m) => m.content);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, pendingUser, streaming]);

  const run = useCallback(
    async (conversationId: string, message: string | null, regenerate = false) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setIsGenerating(true);
      setStreaming("");
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Your session expired. Please sign in again.");

        const res = await fetch("/api/ai-chat", {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            conversation_id: conversationId,
            message: message ?? "",
            regenerate,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(
            payload?.error ?? "LEVELUP AI is temporarily unavailable. Please try again.",
          );
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let acc = "";
        let failed: string | null = null;

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            try {
              const evt = JSON.parse(line.slice(5).trim()) as {
                type: string;
                text?: string;
                message?: string;
              };
              if (evt.type === "delta" && evt.text) {
                acc += evt.text;
                setStreaming(acc);
              } else if (evt.type === "error") {
                failed = evt.message ?? "LEVELUP AI is temporarily unavailable.";
              }
            } catch {
              /* ignore partial frame */
            }
          }
        }
        if (failed) throw new Error(failed);
      } catch (error) {
        const err = error as Error;
        if (err.name !== "AbortError") {
          toast.error(err.message || "LEVELUP AI is temporarily unavailable. Please try again.");
        }
      } finally {
        abortRef.current = null;
        setIsGenerating(false);
        setPendingUser(null);
        setStreaming("");
        await queryClient.invalidateQueries({ queryKey: ["ai-thread", conversationId] });
        queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
        queryClient.invalidateQueries({ queryKey: ["ai-status"] });
      }
    },
    [queryClient],
  );

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Your session expired. Please sign in again.");
    return { "content-type": "application/json", Authorization: `Bearer ${token}` };
  }, []);

  const runImage = useCallback(
    async (conversationId: string, prompt: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setIsGenerating(true);
      setMediaStatus("Preparing your image…");
      try {
        const res = await fetch("/api/ai-image", {
          method: "POST",
          headers: await authHeaders(),
          body: JSON.stringify({
            conversation_id: conversationId,
            prompt,
            aspect_ratio: imageRatio,
            quality: imageQuality,
            count: imageCount,
          }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(payload?.error ?? "Image generation is temporarily unavailable.");
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let failed: string | null = null;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            try {
              const evt = JSON.parse(line.slice(5).trim()) as {
                type: string;
                message?: string;
              };
              if (evt.type === "status") setMediaStatus(evt.message ?? null);
              else if (evt.type === "error") failed = evt.message ?? "Image generation failed.";
            } catch {
              /* ignore partial frame */
            }
          }
        }
        if (failed) throw new Error(failed);
      } catch (error) {
        const err = error as Error;
        if (err.name !== "AbortError") toast.error(err.message || "Image generation failed.");
      } finally {
        abortRef.current = null;
        setIsGenerating(false);
        setPendingUser(null);
        setMediaStatus(null);
        await queryClient.invalidateQueries({ queryKey: ["ai-thread", conversationId] });
        queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
      }
    },
    [authHeaders, imageCount, imageQuality, imageRatio, queryClient],
  );

  const startVideo = useCallback(
    async (conversationId: string, prompt: string) => {
      setIsGenerating(true);
      setMediaStatus("Planning your video…");
      try {
        const res = await fetch("/api/ai-video", {
          method: "POST",
          headers: await authHeaders(),
          body: JSON.stringify({
            conversation_id: conversationId,
            prompt,
            duration_seconds: videoSeconds,
            aspect_ratio: videoAspect,
            quality: videoQuality,
          }),
        });
        const payload = (await res.json().catch(() => null)) as
          | { job_id?: string; error?: string }
          | null;
        if (!res.ok || !payload?.job_id) {
          throw new Error(payload?.error ?? "Video generation is temporarily unavailable.");
        }
        setVideoJob({ id: payload.job_id, progress: 5, status: "queued" });
        await queryClient.invalidateQueries({ queryKey: ["ai-thread", conversationId] });
      } catch (error) {
        toast.error((error as Error).message || "Video generation failed.");
        setIsGenerating(false);
        setMediaStatus(null);
        setPendingUser(null);
      }
    },
    [authHeaders, queryClient, videoAspect, videoQuality, videoSeconds],
  );

  // Drives the video job forward: each poll advances one step server-side.
  useEffect(() => {
    if (!videoJob || ["completed", "failed", "cancelled"].includes(videoJob.status)) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/ai-video-status", {
          method: "POST",
          headers: await authHeaders(),
          body: JSON.stringify({ job_id: videoJob.id }),
        });
        const data = (await res.json().catch(() => null)) as {
          status?: string;
          progress?: number;
          error_message?: string;
        } | null;
        if (cancelled || !data?.status) return;
        setVideoJob({
          id: videoJob.id,
          progress: data.progress ?? videoJob.progress,
          status: data.status,
        });
        setMediaStatus(
          data.status === "completed"
            ? null
            : `Creating your video — ${data.status} (${data.progress ?? 0}%)`,
        );
        if (["completed", "failed", "cancelled"].includes(data.status)) {
          setIsGenerating(false);
          setPendingUser(null);
          setMediaStatus(null);
          if (data.status === "failed") {
            toast.error(data.error_message || "Video generation failed.");
          }
          if (activeId) {
            await queryClient.invalidateQueries({ queryKey: ["ai-thread", activeId] });
          }
          queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
        }
      } catch {
        /* transient — the next poll retries */
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [videoJob, authHeaders, activeId, queryClient]);

  async function submit(text?: string) {
    const value = (text ?? input).trim();
    if (!value || isGenerating) return;
    setInput("");
    setPendingUser(value);
    let id = activeId;
    if (!id) {
      try {
        const created = await createFn({});
        id = created.id;
        setActiveId(id);
      } catch {
        setPendingUser(null);
        toast.error("Could not start a new research session.");
        return;
      }
    }
    if (mode === "image") await runImage(id, value);
    else if (mode === "video") await startVideo(id, value);
    else await run(id, value);
  }


  async function newChat() {
    if (isGenerating) abortRef.current?.abort();
    try {
      const created = await createFn({});
      setActiveId(created.id);
      setInput("");
      queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
    } catch {
      toast.error("Could not start a new research session.");
    }
  }

  async function regenerate() {
    if (!activeId || isGenerating) return;
    await run(activeId, null, true);
  }

  const sidebar = (
    <ConversationList
      items={conversations.data ?? []}
      activeId={activeId}
      onSelect={(id) => setActiveId(id)}
      onNew={newChat}
      onRename={(id, title) => setRenameTarget({ id, title })}
      onDelete={(id) => setDeleteTarget(id)}
    />
  );

  const aiDisabled = status.data?.enabled === false;
  const lastIsAssistant = messages.at(-1)?.role === "assistant";

  return (
    <div className="mx-auto flex h-[calc(100vh-9rem)] max-w-6xl gap-6">
      <aside className="hidden w-64 shrink-0 md:flex">{sidebar}</aside>

      <section className="surface-panel flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Conversations" className="md:hidden">
                <MessageSquare className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-4">
              <SheetTitle className="sr-only">Conversations</SheetTitle>
              {sidebar}
            </SheetContent>
          </Sheet>
          <Sparkles className="h-5 w-5 text-accent" />
          <h1 className="truncate text-sm font-semibold sm:text-base">
            LEVELUP AI Research Assistant
          </h1>
          {status.data && (
            <span className="ml-auto hidden text-xs text-muted-foreground sm:block">
              {status.data.used}/{status.data.limit} today
            </span>
          )}
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-6 sm:px-6">
          {messages.length === 0 && !pendingUser && (
            <Welcome onPick={(prompt) => setInput(prompt)} />
          )}
          {messages.map((m) => (
            <Bubble key={m.id} role={m.role} content={m.content} />
          ))}
          {pendingUser && <Bubble role="user" content={pendingUser} />}
          {streaming && <Bubble role="assistant" content={streaming} />}
          {isGenerating && !streaming && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>{mediaStatus ?? "LEVELUP AI is thinking"}</span>
                <span className="flex gap-1">
                  <Dot delay="0ms" />
                  <Dot delay="150ms" />
                  <Dot delay="300ms" />
                </span>
              </div>
              {videoJob && !["completed", "failed", "cancelled"].includes(videoJob.status) && (
                <div className="max-w-sm space-y-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${videoJob.progress}%` }}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs"
                    onClick={async () => {
                      try {
                        await cancelJobFn({ data: { jobId: videoJob.id } });
                        setVideoJob({ ...videoJob, status: "cancelled" });
                      } catch {
                        toast.error("Could not cancel this video.");
                      }
                    }}
                  >
                    Cancel video
                  </Button>
                </div>
              )}
            </div>
          )}

          {!isGenerating && lastIsAssistant && (
            <div className="flex justify-start">
              <Button variant="ghost" size="sm" onClick={regenerate} className="text-xs">
                <RefreshCw className="mr-1 h-3 w-3" /> Regenerate
              </Button>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-border p-3 sm:p-4">
          {aiDisabled ? (
            <p className="py-2 text-center text-sm text-muted-foreground">
              LEVELUP AI is temporarily unavailable.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <ModeTab active={mode === "chat"} onClick={() => setMode("chat")}>
                  <Sparkles className="h-3.5 w-3.5" /> Chat
                </ModeTab>
                {caps.data?.image.enabled && (
                  <ModeTab active={mode === "image"} onClick={() => setMode("image")}>
                    <ImageIcon className="h-3.5 w-3.5" /> Image
                  </ModeTab>
                )}
                {caps.data?.video.enabled && (
                  <ModeTab active={mode === "video"} onClick={() => setMode("video")}>
                    <Video className="h-3.5 w-3.5" /> Video
                  </ModeTab>
                )}

                {mode === "image" && caps.data && (
                  <>
                    <Picker
                      label="Ratio"
                      value={imageRatio}
                      onChange={setImageRatio}
                      options={caps.data.image.aspectRatios}
                    />
                    <Picker
                      label="Quality"
                      value={imageQuality}
                      onChange={setImageQuality}
                      options={[...caps.data.image.qualities]}
                    />
                    <Picker
                      label="Count"
                      value={String(imageCount)}
                      onChange={(v) => setImageCount(Number(v))}
                      options={Array.from({ length: caps.data.image.maxPerRequest }, (_, i) =>
                        String(i + 1),
                      )}
                    />
                  </>
                )}
                {mode === "video" && caps.data && (
                  <>
                    <Picker
                      label="Seconds"
                      value={String(videoSeconds)}
                      onChange={(v) => setVideoSeconds(Number(v))}
                      options={[4, 8, 16, 24, 32, 40]
                        .filter((s) => s <= caps.data!.video.maxDurationSeconds)
                        .map(String)}
                    />
                    <Picker
                      label="Ratio"
                      value={videoAspect}
                      onChange={setVideoAspect}
                      options={caps.data.video.aspectRatios}
                    />
                    <Picker
                      label="Quality"
                      value={videoQuality}
                      onChange={setVideoQuality}
                      options={[...caps.data.video.resolutions]}
                    />
                    <span className="text-[0.7rem] text-muted-foreground">
                      Max {caps.data.video.maxDurationSeconds}s per video
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-end gap-2">
                <Textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                  rows={2}
                  maxLength={6000}
                  placeholder={
                    mode === "image"
                      ? "Describe the image you want…"
                      : mode === "video"
                        ? "Describe the video scene you want…"
                        : "Ask a research question…"
                  }
                  className="max-h-40 resize-none"
                />

              {isGenerating ? (
                <Button
                  onClick={() => abortRef.current?.abort()}
                  variant="secondary"
                  size="icon"
                  aria-label="Stop generating"
                >
                  <Square className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  onClick={() => void submit()}
                  disabled={!input.trim()}
                  size="icon"
                  aria-label="Send"
                >
                  <Send className="h-4 w-4" />
                </Button>
              )}
              </div>
            </div>
          )}

        </div>
      </section>

      <Dialog open={Boolean(renameTarget)} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
          </DialogHeader>
          <Input
            value={renameTarget?.title ?? ""}
            onChange={(e) =>
              setRenameTarget((t) => (t ? { ...t, title: e.target.value } : t))
            }
            maxLength={80}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (!renameTarget) return;
                try {
                  await renameFn({
                    data: { conversationId: renameTarget.id, title: renameTarget.title },
                  });
                  setRenameTarget(null);
                  queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
                } catch {
                  toast.error("Could not rename this conversation.");
                }
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this research conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              All messages in this conversation will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                const id = deleteTarget;
                setDeleteTarget(null);
                if (!id) return;
                try {
                  await deleteFn({ data: { conversationId: id } });
                  if (activeId === id) setActiveId(null);
                  queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
                } catch {
                  toast.error("Could not delete this conversation.");
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ModeTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition",
        active
          ? "border-transparent bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

function Picker({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
}) {
  return (
    <label className="inline-flex items-center gap-1 text-[0.7rem] text-muted-foreground">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}


function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-accent"
      style={{ animationDelay: delay }}
    />
  );
}

function ConversationList({
  items,
  activeId,
  onSelect,
  onNew,
  onRename,
  onDelete,
}: {
  items: { id: string; title: string; updated_at: string }[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex h-full w-full flex-col">
      <Button onClick={onNew} variant="outline" className="w-full">
        <Plus className="mr-2 h-4 w-4" /> New Research
      </Button>
      <ul className="mt-4 min-h-0 flex-1 space-y-1 overflow-y-auto">
        {items.map((c) => (
          <li key={c.id} className="group relative">
            <button
              onClick={() => onSelect(c.id)}
              className={cn(
                "w-full rounded-md px-3 py-2 pr-14 text-left transition",
                activeId === c.id ? "bg-secondary" : "hover:bg-muted",
              )}
            >
              <span className="block truncate text-sm font-medium">
                {c.title || "New Research"}
              </span>
              <span className="block text-[0.7rem] text-muted-foreground">
                {new Date(c.updated_at).toLocaleString()}
              </span>
            </button>
            <div className="absolute right-1 top-2 flex gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
              <button
                aria-label="Rename conversation"
                onClick={() => onRename(c.id, c.title)}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                aria-label="Delete conversation"
                onClick={() => onDelete(c.id)}
                className="rounded p-1 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto max-w-xl py-8 text-center">
      <Sparkles className="mx-auto h-8 w-8 text-accent" />
      <h2 className="font-display mt-3 text-xl font-bold">LEVELUP AI</h2>
      <p className="text-sm font-medium text-muted-foreground">
        Your Intelligent Research &amp; Learning Assistant
      </p>
      <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
        Ask questions, explore ideas, understand difficult concepts and level up your research.
      </p>
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => onPick(s)}
            className="rounded-lg border border-border px-3 py-2 text-left text-sm transition hover:bg-muted"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function Bubble({ role, content }: { role: string; content: string }) {
  const isUser = role === "user";
  const [copied, setCopied] = useState(false);

  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div className={cn("min-w-0 max-w-[92%] sm:max-w-[85%]", isUser && "flex flex-col items-end")}>
        <div
          className={cn(
            "min-w-0 rounded-xl px-4 py-3 text-sm leading-relaxed",
            isUser
              ? "whitespace-pre-wrap bg-primary text-primary-foreground"
              : "bg-muted text-foreground",
          )}
        >
          {isUser ? content : <MediaMessage content={content} />}
        </div>
        {!isUser && (
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(content);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        )}
      </div>
    </div>
  );
}
