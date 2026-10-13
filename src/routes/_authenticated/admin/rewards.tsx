import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  adminGetContributionFileUrl,
  adminListContributions,
  adminListWithdrawals,
  adminReviewContribution,
  adminReviewWithdrawal,
} from "@/lib/rewards.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/admin/rewards")({
  head: () => ({
    meta: [
      { title: "Contributions & withdrawals — LEVELUP Admin" },
      { name: "description", content: "Review member contributions and withdrawal requests." },
      { property: "og:title", content: "Contributions & withdrawals — LEVELUP Admin" },
      { property: "og:description", content: "Approve contributions and pay withdrawals." },
    ],
  }),
  component: AdminRewards,
});

type Person = { profiles?: { full_name: string; email: string } | null };

function AdminRewards() {
  const qc = useQueryClient();
  const listC = useServerFn(adminListContributions);
  const listW = useServerFn(adminListWithdrawals);
  const reviewC = useServerFn(adminReviewContribution);
  const reviewW = useServerFn(adminReviewWithdrawal);
  const fileFn = useServerFn(adminGetContributionFileUrl);
  const contributions = useQuery({ queryKey: ["admin-contributions"], queryFn: () => listC({ data: { status: "all" } }) });
  const withdrawals = useQuery({ queryKey: ["admin-withdrawals"], queryFn: () => listW({ data: { status: "all" } }) });

  const decideC = useMutation({
    mutationFn: (v: { id: string; approve: boolean; points?: number; note?: string }) => reviewC({ data: v }),
    onSuccess: () => { toast.success("Contribution reviewed"); qc.invalidateQueries({ queryKey: ["admin-contributions"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const decideW = useMutation({
    mutationFn: (v: { id: string; action: "paid" | "rejected"; note?: string }) => reviewW({ data: v }),
    onSuccess: () => { toast.success("Withdrawal updated"); qc.invalidateQueries({ queryKey: ["admin-withdrawals"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  async function openFile(id: string) {
    const { url } = await fileFn({ data: { id } });
    if (url) window.open(url, "_blank", "noopener");
    else toast.error("No file attached");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <h1 className="text-2xl font-bold md:text-3xl">Contributions & withdrawals</h1>

      <section>
        <h2 className="text-lg font-semibold">Contributions</h2>
        {contributions.isLoading ? <Skeleton className="mt-3 h-32" /> : (contributions.data ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No contributions yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {(contributions.data ?? []).map((c) => {
              const who = (c as unknown as Person).profiles;
              return (
                <li key={c.id} className="surface-panel space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{c.title}</span>
                    <Badge variant="secondary">{c.content_type}</Badge>
                    <Badge variant={c.status === "approved" ? "default" : "outline"}>{c.status}</Badge>
                    <span className="text-muted-foreground">{who?.full_name} · {who?.email}</span>
                  </div>
                  {c.description && <p className="text-muted-foreground">{c.description}</p>}
                  <div className="flex flex-wrap gap-2">
                    {c.storage_path && <Button size="sm" variant="outline" onClick={() => openFile(c.id)}>Open file</Button>}
                    {c.status === "pending" && (
                      <>
                        <Button size="sm" onClick={() => {
                          const v = prompt("Points to award (leave blank for default)");
                          if (v === null) return;
                          decideC.mutate({ id: c.id, approve: true, points: v.trim() ? Number(v) : undefined });
                        }}>Approve</Button>
                        <Button size="sm" variant="outline" onClick={() => {
                          const note = prompt("Reason (optional)") ?? undefined;
                          decideC.mutate({ id: c.id, approve: false, note });
                        }}>Reject</Button>
                      </>
                    )}
                    {c.status === "approved" && <span className="text-muted-foreground">{c.points_awarded} points awarded</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Withdrawal requests</h2>
        {withdrawals.isLoading ? <Skeleton className="mt-3 h-32" /> : (withdrawals.data ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No withdrawal requests yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {(withdrawals.data ?? []).map((w) => {
              const who = (w as unknown as Person).profiles;
              return (
                <li key={w.id} className="surface-panel flex flex-wrap items-center gap-3 p-4 text-sm">
                  <span className="font-semibold">₦{Number(w.amount_naira).toLocaleString()}</span>
                  <span className="text-muted-foreground">{w.points} pts · {who?.full_name}</span>
                  <span>{w.bank_name} · {w.account_number} · {w.account_name}</span>
                  <Badge variant={w.status === "paid" ? "default" : "outline"}>{w.status}</Badge>
                  {w.status === "pending" && (
                    <span className="ml-auto flex gap-2">
                      <Button size="sm" onClick={() => decideW.mutate({ id: w.id, action: "paid" })}>Mark paid</Button>
                      <Button size="sm" variant="outline" onClick={() => {
                        const note = prompt("Reason (optional)") ?? undefined;
                        decideW.mutate({ id: w.id, action: "rejected", note });
                      }}>Decline</Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
