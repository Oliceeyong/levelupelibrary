import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import {
  adminGrantCode,
  adminPaymentsOverview,
  adminSetCodeStatus,
  adminSetPrices,
} from "@/lib/payments.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/admin/payments")({
  head: () => ({
    meta: [
      { title: "Payments & access codes — LEVELUP Admin" },
      { name: "description", content: "Manage prices, Paystack payments and member access codes." },
      { property: "og:title", content: "Payments & access codes — LEVELUP Admin" },
      { property: "og:description", content: "Prices, payments and access codes." },
    ],
  }),
  component: AdminPayments,
});

function AdminPayments() {
  const qc = useQueryClient();
  const overviewFn = useServerFn(adminPaymentsOverview);
  const pricesFn = useServerFn(adminSetPrices);
  const grantFn = useServerFn(adminGrantCode);
  const statusFn = useServerFn(adminSetCodeStatus);
  const q = useQuery({ queryKey: ["admin-payments"], queryFn: () => overviewFn() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-payments"] });
  const [email, setEmail] = useState("");
  const [kind, setKind] = useState<"premium" | "lifetime" | "one_time">("premium");

  const savePrices = useMutation({
    mutationFn: (v: { premium: number | null; one_time: number }) => pricesFn({ data: v }),
    onSuccess: () => {
      toast.success("Prices saved");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const grant = useMutation({
    mutationFn: () => grantFn({ data: { email, kind } }),
    onSuccess: (r) => {
      toast.success(`Code ${r.code} granted`);
      setEmail("");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: "active" | "revoked" }) => statusFn({ data: v }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  if (q.isLoading || !q.data) return <Skeleton className="h-64 w-full rounded-xl" />;
  const { prices, payments, codes } = q.data;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <h1 className="text-2xl font-bold md:text-3xl">Payments & access codes</h1>

      <form
        className="surface-panel grid gap-3 p-5 md:grid-cols-3 md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const premiumValue = String(fd.get("premium") ?? "").trim();
          savePrices.mutate({
            premium: premiumValue === "" ? null : Number(premiumValue),
            one_time: Number(fd.get("one_time")),
          });
        }}
      >
        <label className="text-sm">
          Premium price (₦)
          <Input
            name="premium"
            type="number"
            defaultValue={prices.premium ?? ""}
            min={100}
            placeholder="TBD"
          />
          <span className="mt-1 block text-xs text-muted-foreground">
            Leave blank to keep the price unpublished.
          </span>
        </label>
        <label className="text-sm">
          One-time price (₦)
          <Input name="one_time" type="number" defaultValue={prices.one_time} min={100} />
        </label>
        <Button type="submit" disabled={savePrices.isPending}>
          Save prices
        </Button>
      </form>

      <form
        className="surface-panel grid gap-3 p-5 md:grid-cols-[1fr_auto_auto] md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (email) grant.mutate();
        }}
      >
        <label className="text-sm">
          Give a code to member (email)
          <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required />
        </label>
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="premium">Premium</option>
          <option value="lifetime">Lifetime</option>
          <option value="one_time">One-time</option>
        </select>
        <Button type="submit" disabled={grant.isPending}>
          Grant code
        </Button>
      </form>

      <section>
        <h2 className="text-lg font-semibold">Access codes ({codes.length})</h2>
        <ul className="mt-3 space-y-2">
          {codes.map((c) => (
            <li key={c.id} className="surface-panel flex flex-wrap items-center gap-3 p-3 text-sm">
              <span className="font-mono">{c.code}</span>
              <Badge variant="secondary">{c.kind}</Badge>
              <Badge variant={c.status === "active" ? "default" : "outline"}>{c.status}</Badge>
              <span className="text-muted-foreground">
                {c.owner?.email ?? "—"} · {c.source}
              </span>
              {c.status === "active" ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  onClick={() => setStatus.mutate({ id: c.id, status: "revoked" })}
                >
                  Revoke
                </Button>
              ) : c.status === "revoked" ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  onClick={() => setStatus.mutate({ id: c.id, status: "active" })}
                >
                  Restore
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Payments ({payments.length})</h2>
        <ul className="mt-3 space-y-2">
          {payments.map((p) => {
            const who = (p as unknown as { profiles?: { full_name: string; email: string } | null })
              .profiles;
            return (
              <li
                key={p.id}
                className="surface-panel flex flex-wrap items-center gap-3 p-3 text-sm"
              >
                <span>
                  {who?.full_name ?? "Member"}{" "}
                  <span className="text-muted-foreground">{who?.email}</span>
                </span>
                <span>
                  {p.product} · ₦{(Number(p.amount_kobo) / 100).toLocaleString()}
                </span>
                <span className="text-muted-foreground">
                  {new Date(p.created_at).toLocaleString()}
                </span>
                <Badge className="ml-auto" variant={p.status === "success" ? "default" : "outline"}>
                  {p.status}
                </Badge>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
