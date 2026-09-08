import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  createContributionUploadUrl,
  getMyRewards,
  listMyContributions,
  requestWithdrawal,
  submitContribution,
} from "@/lib/rewards.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/rewards")({
  head: () => ({
    meta: [
      { title: "Contribute & Rewards — LEVELUP E-Library" },
      {
        name: "description",
        content: "Share documents and media with LEVELUP, earn points and withdraw your balance.",
      },
      { property: "og:title", content: "Contribute & Rewards — LEVELUP E-Library" },
      { property: "og:description", content: "Earn points for contributions and withdraw them." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RewardsPage,
});

function RewardsPage() {
  const queryClient = useQueryClient();
  const rewardsFn = useServerFn(getMyRewards);
  const listFn = useServerFn(listMyContributions);
  const uploadFn = useServerFn(createContributionUploadUrl);
  const submitFn = useServerFn(submitContribution);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const rewards = useQuery({ queryKey: ["my-rewards"], queryFn: () => rewardsFn({}) });
  const mine = useQuery({ queryKey: ["my-contributions"], queryFn: () => listFn({}) });

  const submit = useMutation({
    mutationFn: async (form: { title: string; description: string; contentType: string }) => {
      setBusy(true);
      let storagePath: string | undefined;
      if (file) {
        const slot = await uploadFn({
          data: { fileName: file.name, mimeType: file.type, fileSize: file.size },
        });
        const { error } = await supabase.storage
          .from("contributions")
          .uploadToSignedUrl(slot.path, slot.token, file);
        if (error) throw new Error("Upload failed. Please try again.");
        storagePath = slot.path;
      }
      return submitFn({
        data: {
          title: form.title,
          description: form.description,
          contentType: form.contentType,
          ...(storagePath
            ? {
                storagePath,
                fileName: file?.name ?? "",
                mimeType: file?.type ?? "",
                fileSize: file?.size ?? 0,
              }
            : {}),
        },
      });
    },
    onSuccess: () => {
      toast.success("Thank you — your contribution is awaiting review");
      setFile(null);
      queryClient.invalidateQueries({ queryKey: ["my-contributions"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not submit"),
    onSettled: () => setBusy(false),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header>
        <h1 className="text-2xl font-bold">Contribute to LEVELUP</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Share a document, image, audio or video. Approved contributions earn you points.
        </p>
      </header>

      <section className="surface-panel p-5 md:p-6">
        {rewards.isLoading ? (
          <Skeleton className="h-20 w-full rounded-lg" />
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Balance</p>
              <p className="text-3xl font-bold">{rewards.data?.balance ?? 0} pts</p>
              <p className="text-sm text-muted-foreground">
                ≈ ₦{(rewards.data?.naira ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="ml-auto">
              <WithdrawDialog
                balance={rewards.data?.balance ?? 0}
                minPoints={rewards.data?.minPoints ?? 500}
              />
            </div>
          </div>
        )}
      </section>

      <form
        className="surface-panel space-y-4 p-5 md:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit.mutate({
            title: String(f.get("title") ?? ""),
            description: String(f.get("description") ?? ""),
            contentType: String(f.get("contentType") ?? "document"),
          });
          e.currentTarget.reset();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="title">Title</Label>
          <Input id="title" name="title" required minLength={3} maxLength={200} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">What is it about?</Label>
          <Textarea id="description" name="description" rows={4} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contentType">Type</Label>
          <select
            id="contentType"
            name="contentType"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="document">Document</option>
            <option value="image">Image</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="file">File (optional, up to 200 MB)</Label>
          <Input
            id="file"
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            accept=".pdf,.doc,.docx,image/*,video/mp4,video/webm,audio/*"
          />
        </div>
        <Button type="submit" disabled={busy || submit.isPending}>
          {busy ? "Sending…" : "Submit contribution"}
        </Button>
      </form>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Your submissions</h2>
        {mine.isLoading && <Skeleton className="h-24 w-full rounded-xl" />}
        <div className="surface-panel divide-y divide-border">
          {mine.data?.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 p-4">
              <span className="min-w-0 flex-1 truncate text-sm">{c.title}</span>
              <Badge variant={c.status === "approved" ? "default" : "secondary"}>{c.status}</Badge>
              {c.points_awarded > 0 && <Badge variant="outline">+{c.points_awarded} pts</Badge>}
            </div>
          ))}
          {mine.data?.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">Nothing submitted yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function WithdrawDialog({ balance, minPoints }: { balance: number; minPoints: number }) {
  const queryClient = useQueryClient();
  const withdrawFn = useServerFn(requestWithdrawal);
  const [open, setOpen] = useState(false);

  const withdraw = useMutation({
    mutationFn: (form: {
      bankName: string;
      accountNumber: string;
      accountName: string;
      points: number;
    }) => withdrawFn({ data: form }),
    onSuccess: () => {
      toast.success("Withdrawal request sent for review");
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["my-rewards"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not request a withdrawal"),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button disabled={balance < minPoints}>Withdraw</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Withdraw your points</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            withdraw.mutate({
              bankName: String(f.get("bankName") ?? ""),
              accountNumber: String(f.get("accountNumber") ?? ""),
              accountName: String(f.get("accountName") ?? ""),
              points: Number(f.get("points") ?? 0),
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="bankName">Bank name</Label>
            <Input id="bankName" name="bankName" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="accountNumber">Account number</Label>
            <Input id="accountNumber" name="accountNumber" inputMode="numeric" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="accountName">Account holder name</Label>
            <Input id="accountName" name="accountName" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="points">Points to withdraw (minimum {minPoints})</Label>
            <Input
              id="points"
              name="points"
              type="number"
              min={minPoints}
              max={balance}
              defaultValue={balance}
              required
            />
          </div>
          <Button type="submit" disabled={withdraw.isPending}>
            Send request
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
