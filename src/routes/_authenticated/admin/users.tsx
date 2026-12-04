import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import {
  adminCreateGroup,
  adminListGroups,
  adminListUsers,
  adminSetGroupMembership,
  adminSetUserRole,
  adminSetUserStatus,
  type AdminUser,
} from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/admin/users")({
  head: () => ({
    meta: [
      { title: "Users & groups — LEVELUP E-Library" },
      { name: "description", content: "Manage members, account status and access groups." },
      { property: "og:title", content: "Users & groups — LEVELUP E-Library" },
      { property: "og:description", content: "Member and group administration." },
    ],
  }),
  component: AdminUsers,
});

function AdminUsers() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [gender, setGender] = useState("all");
  const [status, setStatus] = useState("all");

  const usersFn = useServerFn(adminListUsers);
  const groupsFn = useServerFn(adminListGroups);
  const statusFn = useServerFn(adminSetUserStatus);
  const roleFn = useServerFn(adminSetUserRole);
  const membershipFn = useServerFn(adminSetGroupMembership);
  const createGroupFn = useServerFn(adminCreateGroup);

  const users = useQuery({
    queryKey: ["admin-users", search, gender, status],
    queryFn: () => {
      const filters: { search?: string; gender?: string; status?: string } = {};
      if (search) filters.search = search;
      if (gender !== "all") filters.gender = gender;
      if (status !== "all") filters.status = status;
      return usersFn({ data: filters });
    },
  });
  const groups = useQuery({ queryKey: ["admin-groups"], queryFn: () => groupsFn({}) });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    queryClient.invalidateQueries({ queryKey: ["admin-groups"] });
  };

  const setStatusM = useMutation({
    mutationFn: (v: { userId: string; status: "active" | "suspended" }) => statusFn({ data: v }),
    onSuccess: () => {
      toast.success("Account updated");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message || "Could not update account"),
  });

  const setRole = useMutation({
    mutationFn: (v: { userId: string; role: "user" | "admin" }) => roleFn({ data: v }),
    onSuccess: () => {
      toast.success("User role updated");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message || "Could not update user role"),
  });

  const setMembership = useMutation({
    mutationFn: (v: { userId: string; groupId: string; member: boolean }) =>
      membershipFn({ data: v }),
    onSuccess: () => {
      toast.success("Group membership updated");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message || "Could not update membership"),
  });

  const createGroup = useMutation({
    mutationFn: (name: string) => createGroupFn({ data: { name } }),
    onSuccess: () => {
      toast.success("Group created");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message || "Could not create group"),
  });

  const rows = (users.data?.users ?? []) as AdminUser[];
  const canManageRoles = Boolean(users.data?.canManageRoles);
  const currentUserId = users.data?.currentUserId as string | undefined;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">Users & groups</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Suspend accounts, review member details and manage group access.
        </p>
      </div>

      <section className="surface-panel p-5">
        <h2 className="text-base font-semibold">Access groups</h2>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const name = String(f.get("name") ?? "").trim();
            if (!name) return;
            createGroup.mutate(name);
            e.currentTarget.reset();
          }}
        >
          <Input name="name" placeholder="New group name" className="max-w-xs" />
          <Button type="submit" variant="outline">
            Create group
          </Button>
        </form>
        <div className="mt-4 flex flex-wrap gap-2">
          {(groups.data ?? []).map((g: { id: string; name: string }) => (
            <Badge key={g.id} variant="secondary">
              {g.name}
            </Badge>
          ))}
        </div>
      </section>

      <section>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input
            placeholder="Search name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1"
          />
          <Select value={gender} onValueChange={setGender}>
            <SelectTrigger className="sm:w-44">
              <SelectValue placeholder="Gender" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All genders</SelectItem>
              <SelectItem value="male">Male</SelectItem>
              <SelectItem value="female">Female</SelectItem>
              <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="sm:w-40">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {users.isLoading ? (
          <Skeleton className="mt-6 h-64 rounded-xl" />
        ) : (
          <ul className="mt-6 space-y-3">
            {rows.map((u) => (
              <li key={u.id} className="surface-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{u.full_name || "Unnamed member"}</p>
                    <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[u.gender, u.institution, u.department].filter(Boolean).join(" · ") ||
                        "No profile details"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={u.status === "active" ? "default" : "destructive"}>
                      {u.status}
                    </Badge>
                    <Badge variant="secondary">{u.role}</Badge>
                    <Badge variant="outline">{u.download_count} downloads</Badge>
                    <Button
                      size="sm"
                      variant={u.status === "active" ? "destructive" : "default"}
                      disabled={u.is_chief_admin || setStatusM.isPending}
                      onClick={() =>
                        setStatusM.mutate({
                          userId: u.id,
                          status: u.status === "active" ? "suspended" : "active",
                        })
                      }
                    >
                      {u.status === "active" ? "Suspend" : "Activate"}
                    </Button>
                    {canManageRoles && !u.is_chief_admin && u.id !== currentUserId && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={setRole.isPending}
                        onClick={() => {
                          const nextRole = u.role === "admin" ? "user" : "admin";
                          const action =
                            nextRole === "admin" ? "promote" : "remove admin access from";
                          if (!window.confirm(`Are you sure you want to ${action} ${u.full_name}?`))
                            return;
                          setRole.mutate({ userId: u.id, role: nextRole });
                        }}
                      >
                        {u.role === "admin" ? "Remove admin" : "Promote to admin"}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Groups:</span>
                  {(groups.data ?? []).map((g: { id: string; name: string }) => {
                    const member = u.groups.some((x) => x.id === g.id);
                    return (
                      <button
                        key={g.id}
                        onClick={() =>
                          setMembership.mutate({ userId: u.id, groupId: g.id, member: !member })
                        }
                        className={
                          member
                            ? "rounded-full bg-primary px-3 py-1 text-xs text-primary-foreground"
                            : "rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:bg-muted"
                        }
                      >
                        {g.name}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
