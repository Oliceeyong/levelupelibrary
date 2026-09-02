import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyProfile } from "@/lib/library.functions";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  const profileFn = useServerFn(getMyProfile);
  const { data, isLoading } = useQuery({ queryKey: ["my-profile"], queryFn: () => profileFn({}) });

  if (isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (data?.role !== "admin") {
    return (
      <div className="surface-panel mx-auto max-w-md p-10 text-center">
        <h1 className="text-lg font-semibold">Administrator access only</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your account doesn't have permission to view this area.
        </p>
      </div>
    );
  }
  return <Outlet />;
}
