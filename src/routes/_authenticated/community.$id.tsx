import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, Flag, Trash2 } from "lucide-react";
import {
  deleteCommunityMessage,
  getCommunity,
  inviteToCommunity,
  leaveCommunity,
  listCommunityMessages,
  removeMember,
  reportContent,
  sendCommunityMessage,
  setMemberRole,
  toggleReaction,
} from "@/lib/community.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const EMOJIS = ["👍", "🎉", "💡", "❤️"];

export const Route = createFileRoute("/_authenticated/community/$id")({
  head: () => ({
    meta: [
      { title: "Group chat — LEVELUP E-Library" },
      { name: "description", content: "Chat, react and manage members inside your LEVELUP group." },
      { property: "og:title", content: "Group chat — LEVELUP E-Library" },
      { property: "og:description", content: "Group messaging for LEVELUP members." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CommunityPage,
});

function CommunityPage() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const detailFn = useServerFn(getCommunity);
  const messagesFn = useServerFn(listCommunityMessages);
  const sendFn = useServerFn(sendCommunityMessage);
  const leaveFn = useServerFn(leaveCommunity);
  const inviteFn = useServerFn(inviteToCommunity);
  const [draft, setDraft] = useState("");

  const detail = useQuery({
    queryKey: ["community", id],
    queryFn: () => detailFn({ data: { id } }),
  });
  const isMember = Boolean(detail.data?.membership);

  const messages = useQuery({
    queryKey: ["community-messages", id],
    queryFn: () => messagesFn({ data: { id } }),
    enabled: isMember,
    refetchInterval: 8000,
  });

  const send = useMutation({
    mutationFn: (content: string) => sendFn({ data: { id, content } }),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: ["community-messages", id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const leave = useMutation({
    mutationFn: () => leaveFn({ data: { id } }),
    onSuccess: () => {
      toast.success("You left the group");
      queryClient.invalidateQueries({ queryKey: ["community", id] });
    },
  });

  const invite = useMutation({
    mutationFn: (email: string) => inviteFn({ data: { id, email } }),
    onSuccess: () => toast.success("Invitation sent"),
    onError: (e: Error) => toast.error(e.message),
  });

  if (detail.isLoading) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (!detail.data) return <p className="text-sm text-muted-foreground">Group not found.</p>;

  const { community, membership, members, meId } = detail.data;
  const canManage = membership?.role === "owner" || membership?.role === "admin" || membership?.role === "moderator";

  return (
    <div className="mx-auto max-w-4xl">
      <Button asChild variant="ghost" size="sm" className="mb-3">
        <Link to="/communities">
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          All groups
        </Link>
      </Button>

      <header className="surface-panel flex flex-wrap items-center gap-3 p-4 md:p-6">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold md:text-2xl">{community.name}</h1>
          <p className="text-sm text-muted-foreground">
            {community.member_count} members · {community.is_private ? "Private" : "Public"}
          </p>
        </div>
        {membership && <Badge variant="secondary">{membership.role}</Badge>}
        {membership && membership.role !== "owner" && (
          <Button variant="outline" size="sm" onClick={() => leave.mutate()}>
            Leave
          </Button>
        )}
      </header>

      {!isMember ? (
        <p className="mt-6 text-sm text-muted-foreground">
          Join this group from the groups page to read and post messages.
        </p>
      ) : (
        <Tabs defaultValue="chat" className="mt-6">
          <TabsList>
            <TabsTrigger value="chat">Chat</TabsTrigger>
            <TabsTrigger value="members">Members</TabsTrigger>
          </TabsList>

          <TabsContent value="chat" className="mt-4">
            <div className="surface-panel max-h-[55vh] space-y-3 overflow-y-auto p-4">
              {messages.isLoading && <Skeleton className="h-24 w-full rounded-md" />}
              {messages.data?.items.map((m) => (
                <Message key={m.id} message={m} meId={meId} canManage={canManage} groupId={id} />
              ))}
              {messages.data?.items.length === 0 && (
                <p className="text-sm text-muted-foreground">No messages yet. Say hello.</p>
              )}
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
                placeholder={membership?.is_muted ? "You are muted in this group" : "Message…"}
                disabled={membership?.is_muted}
              />
              <Button type="submit" disabled={send.isPending || !draft.trim() || membership?.is_muted}>
                Send
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="members" className="mt-4 space-y-4">
            {canManage && (
              <form
                className="surface-panel flex flex-wrap gap-2 p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  invite.mutate(String(f.get("email") ?? ""));
                  e.currentTarget.reset();
                }}
              >
                <Input name="email" type="email" placeholder="Invite by member email" className="max-w-xs" required />
                <Button type="submit" disabled={invite.isPending}>
                  Invite
                </Button>
              </form>
            )}
            <div className="surface-panel divide-y divide-border p-2">
              {members.map((m) => (
                <MemberRow key={m.id} member={m} canManage={canManage} groupId={id} meId={meId} />
              ))}
            </div>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

type Msg = {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  author: { full_name: string | null } | null;
  reactions: { counts: Record<string, number>; mine: string[] };
};

function Message({
  message,
  meId,
  canManage,
  groupId,
}: {
  message: Msg;
  meId: string;
  canManage: boolean;
  groupId: string;
}) {
  const queryClient = useQueryClient();
  const reactFn = useServerFn(toggleReaction);
  const removeFn = useServerFn(deleteCommunityMessage);
  const reportFn = useServerFn(reportContent);
  const mine = message.user_id === meId;

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["community-messages", groupId] });

  const react = useMutation({
    mutationFn: (emoji: string) =>
      reactFn({ data: { targetType: "community_message", targetId: message.id, emoji } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => removeFn({ data: { id: message.id } }),
    onSuccess: refresh,
  });
  const report = useMutation({
    mutationFn: (reason: string) =>
      reportFn({ data: { targetType: "community_message", targetId: message.id, reason } }),
    onSuccess: () => toast.success("Reported for review"),
  });

  return (
    <div className={`rounded-lg p-3 ${mine ? "bg-primary/10" : "bg-muted/50"}`}>
      <p className="text-xs font-semibold">
        {message.author?.full_name ?? "Member"}{" "}
        <span className="font-normal text-muted-foreground">
          · {new Date(message.created_at).toLocaleString()}
        </span>
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm">{message.content}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {EMOJIS.map((emoji) => {
          const count = message.reactions.counts[emoji] ?? 0;
          const active = message.reactions.mine.includes(emoji);
          return (
            <button
              key={emoji}
              onClick={() => react.mutate(emoji)}
              className={`rounded-full border px-2 py-0.5 text-xs ${
                active ? "border-primary bg-primary/10" : "border-border"
              }`}
            >
              {emoji} {count > 0 ? count : ""}
            </button>
          );
        })}
        <button
          className="ml-1 text-xs text-muted-foreground underline"
          onClick={() => {
            const reason = window.prompt("Why are you reporting this message?");
            if (reason) report.mutate(reason);
          }}
        >
          <Flag className="inline h-3 w-3" /> Report
        </button>
        {(mine || canManage) && (
          <button className="text-xs text-muted-foreground underline" onClick={() => remove.mutate()}>
            <Trash2 className="inline h-3 w-3" /> Delete
          </button>
        )}
      </div>
    </div>
  );
}

function MemberRow({
  member,
  canManage,
  groupId,
  meId,
}: {
  member: {
    id: string;
    user_id: string;
    role: string;
    is_muted: boolean;
    author: { full_name: string | null } | null;
  };
  canManage: boolean;
  groupId: string;
  meId: string;
}) {
  const queryClient = useQueryClient();
  const roleFn = useServerFn(setMemberRole);
  const removeFn = useServerFn(removeMember);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["community", groupId] });

  const update = useMutation({
    mutationFn: (patch: { role?: string; isMuted?: boolean }) =>
      roleFn({
        data: {
          memberId: member.id,
          role: patch.role ?? "",
          ...(patch.isMuted === undefined ? {} : { isMuted: patch.isMuted }),
        },
      }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const kick = useMutation({
    mutationFn: () => removeFn({ data: { memberId: member.id } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="flex flex-wrap items-center gap-2 p-3">
      <span className="min-w-0 flex-1 truncate text-sm">
        {member.author?.full_name ?? "Member"} {member.user_id === meId && "(you)"}
      </span>
      <Badge variant="secondary">{member.role}</Badge>
      {member.is_muted && <Badge variant="destructive">muted</Badge>}
      {canManage && member.role !== "owner" && (
        <>
          <Button size="sm" variant="ghost" onClick={() => update.mutate({ isMuted: !member.is_muted })}>
            {member.is_muted ? "Unmute" : "Mute"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => update.mutate({ role: member.role === "moderator" ? "member" : "moderator" })}
          >
            {member.role === "moderator" ? "Make member" : "Make moderator"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => kick.mutate()}>
            Remove
          </Button>
        </>
      )}
    </div>
  );
}
