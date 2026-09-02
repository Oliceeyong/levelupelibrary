import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Plus, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  createConversation,
  getConversation,
  listConversations,
  researchChat,
} from "@/lib/ai.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/research")({
  head: () => ({
    meta: [
      { title: "AI Research Assistant — LEVELUP E-Library" },
      {
        name: "description",
        content: "Explore topics and clarify concepts with the LEVELUP AI research assistant.",
      },
      { property: "og:title", content: "AI Research Assistant — LEVELUP E-Library" },
      { property: "og:description", content: "Research support without invented citations." },
    ],
  }),
  component: ResearchPage,
});

type Msg = { id: string; role: string; content: string };

function ResearchPage() {
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const listFn = useServerFn(listConversations);
  const createFn = useServerFn(createConversation);
  const getFn = useServerFn(getConversation);
  const chatFn = useServerFn(researchChat);

  const conversations = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: () => listFn({}),
  });

  const thread = useQuery({
    queryKey: ["ai-thread", activeId],
    queryFn: () => getFn({ data: { conversationId: activeId! } }),
    enabled: Boolean(activeId),
  });

  const newChat = useMutation({
    mutationFn: () => createFn({}),
    onSuccess: (c: { id: string }) => {
      setActiveId(c.id);
      queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
    },
  });

  const send = useMutation({
    mutationFn: async (message: string) => {
      let id = activeId;
      if (!id) {
        const created = await createFn({});
        id = created.id;
        setActiveId(id);
      }
      return chatFn({ data: { conversationId: id, message } });
    },
    onSuccess: () => {
      setPendingUser(null);
      queryClient.invalidateQueries({ queryKey: ["ai-thread", activeId] });
      queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
    },
    onError: (e: Error) => {
      setPendingUser(null);
      toast.error(e.message || "LEVELUP AI could not respond right now.");
    },
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread.data, pendingUser, send.isPending]);

  const messages = ((thread.data?.messages ?? []) as Msg[]).filter((m) => m.content);

  function submit() {
    const text = input.trim();
    if (!text || send.isPending) return;
    setInput("");
    setPendingUser(text);
    send.mutate(text);
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-8rem)] max-w-6xl gap-6">
      <aside className="hidden w-60 shrink-0 flex-col md:flex">
        <Button onClick={() => newChat.mutate()} variant="outline" className="w-full">
          <Plus className="mr-2 h-4 w-4" /> New session
        </Button>
        <ul className="mt-4 space-y-1 overflow-y-auto">
          {(conversations.data ?? []).map((c) => (
            <li key={c.id}>
              <button
                onClick={() => setActiveId(c.id)}
                className={cn(
                  "w-full truncate rounded-md px-3 py-2 text-left text-sm transition",
                  activeId === c.id ? "bg-secondary font-medium" : "hover:bg-muted",
                )}
              >
                {c.title || "Untitled session"}
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="surface-panel flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border px-5 py-4">
          <Sparkles className="h-5 w-5 text-accent" />
          <h1 className="text-base font-semibold">AI Research Assistant</h1>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-6">
          {messages.length === 0 && !pendingUser && (
            <div className="mx-auto max-w-md py-10 text-center text-sm text-muted-foreground">
              Ask about a concept, a research direction, or how to structure your work. The
              assistant never invents citations — always verify academic sources.
            </div>
          )}
          {messages.map((m) => (
            <Bubble key={m.id} role={m.role} content={m.content} />
          ))}
          {pendingUser && <Bubble role="user" content={pendingUser} />}
          {send.isPending && (
            <p className="text-sm text-muted-foreground">LEVELUP AI is thinking…</p>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-border p-4">
          <div className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={2}
              placeholder="Ask a research question…"
              className="resize-none"
            />
            <Button onClick={submit} disabled={send.isPending} size="icon" aria-label="Send">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function Bubble({ role, content }: { role: string; content: string }) {
  const isUser = role === "user";
  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap rounded-xl px-4 py-3 text-sm leading-relaxed",
          isUser ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        )}
      >
        {content}
      </div>
    </div>
  );
}
