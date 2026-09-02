import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listMyDownloads } from "@/lib/library.functions";
import { listMyRequests } from "@/lib/downloads.functions";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/downloads")({
  head: () => ({
    meta: [
      { title: "My downloads — LEVELUP E-Library" },
      { name: "description", content: "Your download history and access requests." },
      { property: "og:title", content: "My downloads — LEVELUP E-Library" },
      { property: "og:description", content: "Download history and pending access requests." },
    ],
  }),
  component: DownloadsPage,
});

type HistoryRow = {
  id: string;
  downloaded_at: string;
  authorization_source: string | null;
  resources: { id: string; title: string } | null;
};

type RequestRow = {
  id: string;
  status: string;
  requested_at: string;
  admin_note?: string | null;
  resources?: { id: string; title: string } | null;
};

function DownloadsPage() {
  const historyFn = useServerFn(listMyDownloads);
  const requestsFn = useServerFn(listMyRequests);
  const history = useQuery({ queryKey: ["my-downloads"], queryFn: () => historyFn({}) });
  const requests = useQuery({ queryKey: ["my-requests"], queryFn: () => requestsFn({}) });

  const rows = (history.data ?? []) as unknown as HistoryRow[];
  const reqs = (requests.data ?? []) as unknown as RequestRow[];

  return (
    <div className="mx-auto max-w-4xl space-y-10">
      <section>
        <h1 className="text-2xl font-bold md:text-3xl">Access requests</h1>
        {requests.isLoading ? (
          <Skeleton className="mt-4 h-24 rounded-xl" />
        ) : reqs.length === 0 ? (
          <p className="surface-panel mt-4 p-8 text-center text-sm text-muted-foreground">
            No access requests yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {reqs.map((r) => (
              <li key={r.id} className="surface-panel flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">{r.resources?.title ?? "Resource"}</p>
                  <p className="text-xs text-muted-foreground">
                    Requested {new Date(r.requested_at).toLocaleDateString()}
                  </p>
                </div>
                <Badge
                  variant={
                    r.status === "approved"
                      ? "default"
                      : r.status === "denied"
                        ? "destructive"
                        : "secondary"
                  }
                >
                  {r.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-xl font-bold">Download history</h2>
        {history.isLoading ? (
          <Skeleton className="mt-4 h-24 rounded-xl" />
        ) : rows.length === 0 ? (
          <p className="surface-panel mt-4 p-8 text-center text-sm text-muted-foreground">
            You haven't downloaded anything yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="surface-panel flex items-center justify-between gap-3 p-4">
                <span className="font-medium">{r.resources?.title ?? "Resource"}</span>
                <span className="text-xs text-muted-foreground">
                  {new Date(r.downloaded_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
