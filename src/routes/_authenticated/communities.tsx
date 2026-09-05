import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Lock, Users } from "lucide-react";
import { createCommunity, joinCommunity, listCommunities } from "@/lib/community.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/communities")({
  head: () => ({
    meta: [
      { title: "Groups & Communities — LEVELUP E-Library" },
      {
        name: "description",
        content: "Create or join LEVELUP study groups and communities and chat with members.",
      },
      { property: "og:title", content: "Groups & Communities — LEVELUP E-Library" },
      { property: "og:description", content: "Create, join and chat in LEVELUP communities." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CommunitiesPage,
});

function CommunitiesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const listFn = useServerFn(listCommunities);
  const createFn = useServerFn(createCommunity);
  const joinFn = useServerFn(joinCommunity);

  const { data, isLoading } = useQuery({
    queryKey: ["communities", search],
    queryFn: () => listFn({ data: { search } }),
  });

  const create = useMutation({
    mutationFn: (values: { name: string; description: string; isPrivate: boolean }) =>
      createFn({ data: values }),
    onSuccess: () => {
      toast.success("Group created");
      queryClient.invalidateQueries({ queryKey: ["communities"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const join = useMutation({
    mutationFn: (id: string) => joinFn({ data: { id } }),
    onSuccess: () => {
      toast.success("You joined the group");
      queryClient.invalidateQueries({ queryKey: ["communities"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-bold md:text-3xl">Groups &amp; Communities</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Build a study group, invite members and chat together.
      </p>

      <form
        className="surface-panel mt-6 grid gap-4 p-4 md:grid-cols-2 md:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          create.mutate({
            name: String(f.get("name") ?? ""),
            description: String(f.get("description") ?? ""),
            isPrivate,
          });
          e.currentTarget.reset();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="name">Group name</Label>
          <Input id="name" name="name" required maxLength={80} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">Short description</Label>
          <Textarea id="description" name="description" rows={1} maxLength={500} />
        </div>
        <div className="flex items-center gap-3">
          <Switch id="private" checked={isPrivate} onCheckedChange={setIsPrivate} />
          <Label htmlFor="private">Private — invite only</Label>
        </div>
        <div className="flex md:justify-end">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create group"}
          </Button>
        </div>
      </form>

      <div className="mt-8">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search groups…"
          className="max-w-sm"
        />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {isLoading && <Skeleton className="h-32 w-full rounded-xl" />}
        {data?.map((c) => (
          <div key={c.id} className="surface-panel flex flex-col p-4">
            <div className="flex items-start gap-2">
              <h2 className="min-w-0 flex-1 truncate font-semibold">{c.name}</h2>
              {c.is_private && <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />}
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
              {c.description || "No description"}
            </p>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              {c.member_count} members
            </p>
            <div className="mt-4 flex items-center gap-2">
              {c.myRole ? (
                <>
                  <Badge variant="secondary">{c.myRole}</Badge>
                  <Button asChild size="sm" className="ml-auto">
                    <Link to="/community/$id" params={{ id: c.id }}>
                      Open
                    </Link>
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  onClick={() => join.mutate(c.id)}
                >
                  Join
                </Button>
              )}
            </div>
          </div>
        ))}
        {data && data.length === 0 && (
          <p className="text-sm text-muted-foreground">No groups yet — create the first one.</p>
        )}
      </div>
    </div>
  );
}
