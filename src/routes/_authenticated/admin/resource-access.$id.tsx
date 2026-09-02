import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import {
  adminGetResourceAccess,
  adminGrantPermission,
  adminRevokePermission,
} from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/admin/resource-access/$id")({
  head: () => ({
    meta: [
      { title: "Resource access — LEVELUP E-Library" },
      { name: "description", content: "Grant or revoke download access for a resource." },
      { property: "og:title", content: "Resource access — LEVELUP E-Library" },
      { property: "og:description", content: "Download permission management." },
    ],
  }),
  component: ResourceAccess,
});

type Permission = {
  id: string;
  permission_type: string;
  expires_at: string | null;
  profiles?: { full_name: string; email: string } | null;
  groups?: { name: string } | null;
};

function ResourceAccess() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"all_users" | "group" | "individual">("all_users");
  const [target, setTarget] = useState("");

  const accessFn = useServerFn(adminGetResourceAccess);
  const grantFn = useServerFn(adminGrantPermission);
  const revokeFn = useServerFn(adminRevokePermission);

  const access = useQuery({
    queryKey: ["resource-access", id],
    queryFn: () => accessFn({ data: { resourceId: id } }),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["resource-access", id] });

  const grant = useMutation({
    mutationFn: () => {
      const payload: {
        resourceId: string;
        permissionType: "individual" | "group" | "all_users";
        userId?: string;
        groupId?: string;
      } = { resourceId: id, permissionType: mode };
      if (mode === "individual") payload.userId = target;
      if (mode === "group") payload.groupId = target;
      return grantFn({ data: payload });
    },
    onSuccess: () => {
      toast.success("Access granted");
      setTarget("");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message || "Could not grant access"),
  });

  const revoke = useMutation({
    mutationFn: (permissionId: string) => revokeFn({ data: { permissionId } }),
    onSuccess: () => {
      toast.success("Access revoked");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message || "Could not revoke access"),
  });

  if (access.isLoading || !access.data) return <Skeleton className="h-64 w-full rounded-xl" />;

  const { resource, permissions, groups, users, mode: currentMode } = access.data;
  const perms = permissions as unknown as Permission[];

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        to="/admin/resources"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to resources
      </Link>

      <h1 className="mt-4 text-2xl font-bold">{resource?.title ?? "Resource"}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Current download audience: <span className="font-medium text-foreground">{currentMode}</span>
      </p>

      <div className="surface-panel mt-6 space-y-4 p-6">
        <h2 className="text-base font-semibold">Grant download access</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Select
            value={mode}
            onValueChange={(v) => {
              setMode(v as typeof mode);
              setTarget("");
            }}
          >
            <SelectTrigger className="sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all_users">All users</SelectItem>
              <SelectItem value="group">Specific group</SelectItem>
              <SelectItem value="individual">Specific user</SelectItem>
            </SelectContent>
          </Select>

          {mode !== "all_users" && (
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger className="flex-1">
                <SelectValue placeholder={mode === "group" ? "Choose group" : "Choose user"} />
              </SelectTrigger>
              <SelectContent>
                {mode === "group"
                  ? groups.map((g: { id: string; name: string }) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))
                  : users.map((u: { id: string; full_name: string; email: string }) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.full_name} · {u.email}
                      </SelectItem>
                    ))}
              </SelectContent>
            </Select>
          )}

          <Button
            onClick={() => grant.mutate()}
            disabled={grant.isPending || (mode !== "all_users" && !target)}
          >
            Grant
          </Button>
        </div>
      </div>

      <div className="surface-panel mt-6 p-6">
        <h2 className="text-base font-semibold">Active permissions</h2>
        {perms.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No one can download this resource yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {perms.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-0">
                <div className="min-w-0">
                  <Badge variant="secondary">{p.permission_type}</Badge>
                  <span className="ml-2 text-sm">
                    {p.permission_type === "all_users"
                      ? "Every active member"
                      : p.permission_type === "group"
                        ? (p.groups?.name ?? "Group")
                        : (p.profiles?.full_name ?? p.profiles?.email ?? "User")}
                  </span>
                </div>
                <Button size="sm" variant="ghost" onClick={() => revoke.mutate(p.id)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
