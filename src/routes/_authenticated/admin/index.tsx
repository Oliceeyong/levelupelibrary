import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminDashboardStats } from "@/lib/admin.functions";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      { title: "Admin dashboard — LEVELUP E-Library" },
      { name: "description", content: "Library usage, members and request statistics." },
      { property: "og:title", content: "Admin dashboard — LEVELUP E-Library" },
      { property: "og:description", content: "Library administration overview." },
    ],
  }),
  component: AdminDashboard,
});

function AdminDashboard() {
  const fn = useServerFn(adminDashboardStats);
  const { data, isLoading } = useQuery({ queryKey: ["admin-stats"], queryFn: () => fn({}) });

  if (isLoading || !data) return <Skeleton className="h-64 w-full rounded-xl" />;

  const cards = [
    { label: "Members", value: data.users },
    { label: "Male", value: data.male },
    { label: "Female", value: data.female },
    { label: "Prefer not to say", value: data.prefer_not_to_say },
    { label: "Suspended", value: data.suspended },
    { label: "Resources", value: data.resources },
    { label: "Published", value: data.published },
    { label: "Pending requests", value: data.pendingRequests },
    { label: "Total downloads", value: data.downloads },
  ];

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-bold md:text-3xl">Admin dashboard</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="surface-panel p-5">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{c.label}</p>
            <p className="mt-2 font-display text-3xl font-bold">{c.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
