import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { adminListRequests, adminReviewRequest } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/admin/requests")({
  head: () => ({
    meta: [
      { title: "Download requests — LEVELUP E-Library" },
      { name: "description", content: "Review and decide on member download requests." },
      { property: "og:title", content: "Download requests — LEVELUP E-Library" },
      { property: "og:description", content: "Approve or reject download access requests." },
    ],
  }),
  component: AdminRequests,
});

type RequestRow = {
  id: string;
  status: string;
  requested_at: string;
  profiles?: { full_name: string; email: string } | null;
  resources?: { title: string } | null;
};

function AdminRequests() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(adminListRequests);
  const reviewFn = useServerFn(adminReviewRequest);

  const requests = useQuery({ queryKey: ["admin-requests"], queryFn: () => listFn({}) });

  const review = useMutation({
    mutationFn: (v: { requestId: string; decision: "approved" | "rejected" }) =>
      reviewFn({ data: v }),
    onSuccess: () => {
      toast.success("Request reviewed");
      queryClient.invalidateQueries({ queryKey: ["admin-requests"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not review request"),
  });

  const rows = (requests.data ?? []) as unknown as RequestRow[];

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-bold md:text-3xl">Download requests</h1>
      {requests.isLoading ? (
        <Skeleton className="mt-6 h-48 rounded-xl" />
      ) : rows.length === 0 ? (
        <p className="surface-panel mt-6 p-10 text-center text-sm text-muted-foreground">
          No download requests yet.
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="surface-panel flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{r.resources?.title ?? "Resource"}</p>
                <p className="text-xs text-muted-foreground">
                  {r.profiles?.full_name ?? "Member"} · {r.profiles?.email ?? ""} ·{" "}
                  {new Date(r.requested_at).toLocaleDateString()}
                </p>
              </div>
              <Badge
                variant={
                  r.status === "approved"
                    ? "default"
                    : r.status === "rejected"
                      ? "destructive"
                      : "secondary"
                }
              >
                {r.status}
              </Badge>
              {r.status === "pending" && (
                <>
                  <Button
                    size="sm"
                    onClick={() => review.mutate({ requestId: r.id, decision: "approved" })}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => review.mutate({ requestId: r.id, decision: "rejected" })}
                  >
                    Reject
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
