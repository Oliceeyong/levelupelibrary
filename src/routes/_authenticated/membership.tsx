import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Crown, Ticket } from "lucide-react";
import { z } from "zod";
import {
  getMembership,
  startPaystackCheckout,
  verifyPaystackPayment,
} from "@/lib/payments.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/membership")({
  validateSearch: z.object({ reference: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Membership — LEVELUP E-Library" },
      { name: "description", content: "Go premium or buy one-time access to LEVELUP resources." },
      { property: "og:title", content: "Membership — LEVELUP E-Library" },
      {
        property: "og:description",
        content: "Premium and one-time access, paid securely with Paystack.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Membership,
});

const naira = (n: number | null) => (n === null ? "TBD" : `₦${n.toLocaleString("en-NG")}`);

function Membership() {
  const { reference } = Route.useSearch();
  const qc = useQueryClient();
  const getFn = useServerFn(getMembership);
  const payFn = useServerFn(startPaystackCheckout);
  const verifyFn = useServerFn(verifyPaystackPayment);
  const q = useQuery({ queryKey: ["membership"], queryFn: () => getFn() });
  const checked = useRef(false);

  useEffect(() => {
    if (!reference || checked.current) return;
    checked.current = true;
    verifyFn({ data: { reference } })
      .then((r: { status: string }) => {
        if (r.status === "success") toast.success("Payment confirmed — your access code is ready.");
        else
          toast.message(
            "Your payment is pending confirmation. We'll notify you once it's confirmed.",
          );
        qc.invalidateQueries({ queryKey: ["membership"] });
      })
      .catch(() => toast.error("Could not confirm the payment yet. Please refresh shortly."));
  }, [reference, verifyFn, qc]);

  const pay = useMutation({
    mutationFn: (product: "premium" | "one_time") => payFn({ data: { product } }),
    onSuccess: (r) => {
      window.location.href = r.url;
    },
    onError: (e: Error) => toast.error(e.message || "Could not start payment"),
  });

  if (q.isLoading || !q.data) return <Skeleton className="h-64 w-full rounded-xl" />;
  const { prices, codes, payments } = q.data;

  const plans = [
    {
      id: "premium" as const,
      title: "GO PREMIUM USER",
      icon: Crown,
      price: prices.premium,
      text: "Lifetime access to download all documents.",
    },
    {
      id: "one_time" as const,
      title: "ONE TIME ACCESS",
      icon: Ticket,
      price: prices.one_time,
      text: "A single-use code to download one resource.",
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <h1 className="text-2xl font-bold md:text-3xl">Membership</h1>
      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((p) => (
          <div key={p.id} className="surface-panel flex flex-col p-6">
            <p.icon className="h-6 w-6 text-accent" />
            <h2 className="mt-3 text-lg font-bold">{p.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{p.text}</p>
            <p className="mt-4 text-3xl font-bold">{naira(p.price)}</p>
            <Button
              className="mt-6"
              disabled={pay.isPending || (p.id === "premium" && p.price === null)}
              onClick={() => pay.mutate(p.id)}
            >
              {p.id === "premium" && p.price === null ? "PRICE TO BE ANNOUNCED" : "PAY NOW"}
            </Button>
          </div>
        ))}
      </div>

      <section>
        <h2 className="text-lg font-semibold">My access codes</h2>
        {codes.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No access codes yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {codes.map((c) => (
              <li
                key={c.id}
                className="surface-panel flex items-center justify-between p-3 text-sm"
              >
                <span className="font-mono">{c.code}</span>
                <span className="flex gap-2">
                  <Badge variant="secondary">{c.kind.replace("_", "-")}</Badge>
                  <Badge variant={c.status === "active" ? "default" : "outline"}>{c.status}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Payment history</h2>
        {payments.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {payments.map((p) => (
              <li
                key={p.id}
                className="surface-panel flex items-center justify-between p-3 text-sm"
              >
                <span>
                  {p.product === "premium" ? "Premium" : "One-time"} ·{" "}
                  {naira(Number(p.amount_kobo) / 100)}
                  <span className="ml-2 text-muted-foreground">
                    {new Date(p.created_at).toLocaleDateString()}
                  </span>
                </span>
                <Badge variant={p.status === "success" ? "default" : "outline"}>{p.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
