import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Flag,
  Link2,
  Lock,
  Paperclip,
  Phone,
  Settings,
  Trash2,
  Unlock,
  Video as VideoIcon,
} from "lucide-react";
import {
  clearMyGroupChat,
  createGroupUploadUrl,
  deleteCommunity,
  deleteCommunityMessage,
  getActiveGroupCall,
  getCommunity,
  getGroupAttachmentUrl,
  inviteToCommunity,
  leaveCommunity,
  listCommunityMessages,
  removeMember,
  reportContent,
  sendCommunityMessage,
  setMemberRole,
  startGroupCall,
  toggleReaction,
  updateCommunitySettings,
} from "@/lib/community.functions";
import { supabase } from "@/integrations/supabase/client";
import { GroupCall } from "@/components/community/GroupCall";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const EMOJIS = ["👍", "🎉", "💡", "❤️"];

export const Route = createFileRoute("/_authenticated/community/$id")({
  head: () => ({
    meta: [
      { title: "Group chat — LEVELUP E-Library" },
      { name: "description", content: "Chat, share files, call and manage members inside your LEVELUP group." },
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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detailFn = useServerFn(getCommunity);
  const messagesFn = useServerFn(listCommunityMessages);
  const sendFn = useServerFn(sendCommunityMessage);
  const leaveFn = useServerFn(leaveCommunity);
  const inviteFn = useServerFn(inviteToCommunity);
  const clearFn = useServerFn(clearMyGroupChat);
  const uploadFn = useServerFn(createGroupUploadUrl);
  const startCallFn = useServerFn(startGroupCall);
  const activeCallFn = useServerFn(getActiveGroupCall);

  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [call, setCall] = useState<{ id: string; kind: "audio" | "video" } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const detail = useQuery({
    queryKey: ["community", id],
    queryFn: () => detailFn({ data: { id } }),
    retry: false,
  });
  const isMember = Boolean(detail.data?.membership);

  const messages = useQuery({
    queryKey: ["community-messages", id],
    queryFn: () => messagesFn({ data: { id } }),
    enabled: isMember,
    refetchInterval: 8000,
  });

  const ongoing = useQuery({
    queryKey: ["community-call", id],
    queryFn: () => activeCallFn({ data: { id } }),
    enabled: isMember,
    refetchInterval: 15000,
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
      navigate({ to: "/communities" });
    },
  });

  const invite = useMutation({
    mutationFn: (email: string) => inviteFn({ data: { id, email } }),
    onSuccess: () => toast.success("Invitation sent"),
    onError: (e: Error) => toast.error(e.message),
  });

  const clearChat = useMutation({
    mutationFn: () => clearFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Chat cleared for you");
      queryClient.invalidateQueries({ queryKey: ["community-messages", id] });
    },
  });

  async function onPickFile(file: File) {
    setUploading(true);
    try {
      const slot = await uploadFn({
        data: { id, fileName: file.name, mime: file.type || "application/octet-stream", size: file.size },
      });
      const { error } = await supabase.storage
        .from("community-media")
        .uploadToSignedUrl(slot.path, slot.token, file);
      if (error) throw new Error("Upload failed");
      await sendFn({
        data: {
          id,
          content: draft.trim(),
          attachmentPath: slot.path,
          attachmentMime: file.type,
          attachmentName: file.name,
          attachmentKind: slot.kind,
        },
      });
      setDraft("");
      queryClient.invalidateQueries({ queryKey: ["community-messages", id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send that file");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function beginCall(kind: "audio" | "video") {
    try {
      const row = await startCallFn({ data: { id, kind } });
      setCall({ id: row.id, kind: (row.kind as "audio" | "video") ?? kind });
    } catch {
      toast.error("Could not start the call");
    }
  }

  if (detail.isLoading) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (!detail.data)
    return <p className="text-sm text-muted-foreground">This group is not available.</p>;

  const { community, membership, members, meId } = detail.data;
  const canManage =
    membership?.role === "owner" || membership?.role === "admin" || membership?.role === "moderator";
  const isOwner = membership?.role === "owner";
  const inviteUrl =
    typeof window !== "undefined" ? `${window.location.origin}/join/${community.invite_code}` : "";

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
            {community.is_locked && " · Chat locked"}
          </p>
        </div>
        {membership && <Badge variant="secondary">{membership.role}</Badge>}
        {isMember && (
          <>
            <Button size="sm" variant="outline" onClick={() => beginCall("audio")}>
              <Phone className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => beginCall("video")}>
              <VideoIcon className="h-4 w-4" />
            </Button>
            <InviteDialog url={inviteUrl} name={community.name} />
          </>
        )}
        {canManage && (
          <GroupSettings
            id={id}
            community={community}
            isOwner={Boolean(isOwner)}
            onDeleted={() => navigate({ to: "/communities" })}
          />
        )}
      </header>

      {ongoing.data && !call && (
        <button
          className="surface-panel mt-3 w-full p-3 text-left text-sm font-medium text-primary"
          onClick={() =>
            setCall({ id: ongoing.data!.id, kind: (ongoing.data!.kind as "audio" | "video") ?? "video" })
          }
        >
          A {ongoing.data.kind} call is happening in this group — tap to join
        </button>
      )}

      {call && (
        <GroupCall
          callId={call.id}
          kind={call.kind}
          onLeave={() => {
            setCall(null);
            ongoing.refetch();
          }}
        />
      )}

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
            <div className="mb-2 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={() => clearChat.mutate()}>
                Clear chat
              </Button>
              {membership && membership.role !== "owner" && (
                <Button size="sm" variant="ghost" onClick={() => leave.mutate()}>
                  Exit group
                </Button>
              )}
            </div>
            <div className="surface-panel max-h-[55vh] space-y-3 overflow-y-auto p-4">
              {messages.isLoading && <Skeleton className="h-24 w-full rounded-md" />}
              {messages.data?.items
                .filter((m) => !hidden.includes(m.id))
                .map((m) => (
                  <Message
                    key={m.id}
                    message={m}
                    meId={meId}
                    canManage={canManage}
                    groupId={id}
                    onHide={(mid) => setHidden((prev) => [...prev, mid])}
                  />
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
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onPickFile(file);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={uploading || membership?.is_muted}
                onClick={() => fileRef.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
              <Textarea
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  membership?.is_muted
                    ? "You are muted in this group"
                    : community.is_locked && !canManage
                      ? "Only group admins can post right now"
                      : "Message…"
                }
                disabled={membership?.is_muted || (community.is_locked && !canManage)}
              />
              <Button
                type="submit"
                disabled={
                  send.isPending ||
                  uploading ||
                  !draft.trim() ||
                  membership?.is_muted ||
                  (community.is_locked && !canManage)
                }
              >
                {uploading ? "Sending…" : "Send"}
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
                <Input name="email" type="email" placeholder="Add member by email" className="max-w-xs" required />
                <Button type="submit" disabled={invite.isPending}>
                  Add member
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

function InviteDialog({ url, name }: { url: string; name: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Link2 className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite people to {name}</DialogTitle>
          <DialogDescription>
            Anyone signed in to LEVELUP who opens this link or scans the code joins the group.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-center rounded-lg bg-background p-4">
          {url && <QRCodeSVG value={url} size={168} />}
        </div>
        <div className="flex gap-2">
          <Input readOnly value={url} />
          <Button
            onClick={() => {
              navigator.clipboard.writeText(url);
              toast.success("Link copied");
            }}
          >
            Copy
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GroupSettings({
  id,
  community,
  isOwner,
  onDeleted,
}: {
  id: string;
  community: {
    name: string;
    description: string | null;
    is_private: boolean;
    is_locked: boolean;
  };
  isOwner: boolean;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const saveFn = useServerFn(updateCommunitySettings);
  const deleteFn = useServerFn(deleteCommunity);
  const [name, setName] = useState(community.name);
  const [description, setDescription] = useState(community.description ?? "");
  const [isPrivate, setIsPrivate] = useState(community.is_private);
  const [isLocked, setIsLocked] = useState(community.is_locked);

  const save = useMutation({
    mutationFn: () => saveFn({ data: { id, name, description, isPrivate, isLocked } }),
    onSuccess: () => {
      toast.success("Group settings saved");
      queryClient.invalidateQueries({ queryKey: ["community", id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: () => deleteFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Group deleted");
      queryClient.invalidateQueries({ queryKey: ["communities"] });
      onDeleted();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Settings className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Group settings</DialogTitle>
          <DialogDescription>Only group admins can change these.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="group-name">Group name</Label>
            <Input id="group-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="group-desc">Description</Label>
            <Textarea
              id="group-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="group-private">Private group (invite only)</Label>
            <Switch id="group-private" checked={isPrivate} onCheckedChange={setIsPrivate} />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="group-lock" className="flex items-center gap-1.5">
              {isLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
              Lock chat (only admins can post)
            </Label>
            <Switch id="group-lock" checked={isLocked} onCheckedChange={setIsLocked} />
          </div>
          <Button className="w-full" onClick={() => save.mutate()} disabled={save.isPending}>
            Save settings
          </Button>
          {isOwner && (
            <Button
              variant="destructive"
              className="w-full"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm("Delete this group and all of its messages? This cannot be undone."))
                  remove.mutate();
              }}
            >
              <Trash2 className="mr-1.5 h-4 w-4" /> Delete group
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Msg = {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  deleted_at: string | null;
  attachment_kind: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  hasAttachment: boolean;
  author: { full_name: string | null } | null;
  reactions: { counts: Record<string, number>; mine: string[] };
};

function Message({
  message,
  meId,
  canManage,
  groupId,
  onHide,
}: {
  message: Msg;
  meId: string;
  canManage: boolean;
  groupId: string;
  onHide: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const reactFn = useServerFn(toggleReaction);
  const removeFn = useServerFn(deleteCommunityMessage);
  const reportFn = useServerFn(reportContent);
  const mine = message.user_id === meId;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["community-messages", groupId] });

  const react = useMutation({
    mutationFn: (emoji: string) =>
      reactFn({ data: { targetType: "community_message", targetId: message.id, emoji } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (forAll: boolean) => removeFn({ data: { id: message.id, forAll } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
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
      {message.deleted_at ? (
        <p className="mt-1 text-sm italic text-muted-foreground">This message was deleted</p>
      ) : (
        <>
          {message.content && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{message.content}</p>
          )}
          {message.hasAttachment && <Attachment message={message} />}
        </>
      )}
      {!message.deleted_at && (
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
          <button className="text-xs text-muted-foreground underline" onClick={() => onHide(message.id)}>
            Delete for me
          </button>
          {(mine || canManage) && (
            <button
              className="text-xs text-muted-foreground underline"
              onClick={() => remove.mutate(true)}
            >
              <Trash2 className="inline h-3 w-3" /> Delete for everyone
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Attachment({ message }: { message: Msg }) {
  const urlFn = useServerFn(getGroupAttachmentUrl);
  const { data } = useQuery({
    queryKey: ["group-attachment", message.id],
    queryFn: () => urlFn({ data: { messageId: message.id } }),
    staleTime: 50 * 60 * 1000,
  });
  const url = data?.url;
  if (!url) return <div className="mt-2 h-24 w-full max-w-sm animate-pulse rounded-lg bg-muted" />;
  if (message.attachment_kind === "image")
    return (
      <img
        src={url}
        alt={message.attachment_name ?? "Shared image"}
        className="mt-2 max-h-72 w-auto rounded-lg"
        loading="lazy"
      />
    );
  if (message.attachment_kind === "video")
    return <video src={url} controls className="mt-2 max-h-72 w-full max-w-md rounded-lg" />;
  if (message.attachment_kind === "audio") return <audio src={url} controls className="mt-2 w-full max-w-sm" />;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="mt-2 inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm underline"
    >
      <Paperclip className="h-4 w-4" />
      {message.attachment_name ?? "Document"}
    </a>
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
            onClick={() => update.mutate({ role: member.role === "admin" ? "member" : "admin" })}
          >
            {member.role === "admin" ? "Unmake admin" : "Make admin"}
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
