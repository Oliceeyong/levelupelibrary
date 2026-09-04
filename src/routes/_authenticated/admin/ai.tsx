import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminAiAnalytics, adminGetAiSettings, adminUpdateAiSettings } from "@/lib/ai.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  adminGetMediaSettings,
  adminMediaAnalytics,
  adminUpdateMediaSettings,
} from "@/lib/media.functions";

export const Route = createFileRoute("/_authenticated/admin/ai")({
  head: () => ({
    meta: [
      { title: "AI settings & usage — LEVELUP E-Library admin" },
      {
        name: "description",
        content: "Configure the LEVELUP AI assistant and monitor research usage across the library.",
      },
      { property: "og:title", content: "AI settings & usage — LEVELUP admin" },
      { property: "og:description", content: "Manage AI limits, model and availability." },
    ],
  }),
  component: AdminAiPage,
});

const MODELS = [
  "openai/gpt-5.6-luna",
  "openai/gpt-5.6-terra",
  "openai/gpt-5.6-sol",
  "openai/gpt-5.4-mini",
  "google/gemini-3.7-flash",
];

function AdminAiPage() {
  const queryClient = useQueryClient();
  const settingsFn = useServerFn(adminGetAiSettings);
  const updateFn = useServerFn(adminUpdateAiSettings);
  const analyticsFn = useServerFn(adminAiAnalytics);

  const settings = useQuery({ queryKey: ["admin-ai-settings"], queryFn: () => settingsFn({}) });
  const analytics = useQuery({ queryKey: ["admin-ai-analytics"], queryFn: () => analyticsFn({}) });

  const [form, setForm] = useState({
    enabled: true,
    model: "openai/gpt-5.6-luna",
    userDailyLimit: 20,
    adminDailyLimit: 200,
    maxOutputTokens: 2000,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);

  async function save() {
    setSaving(true);
    try {
      await updateFn({ data: form });
      toast.success("AI settings saved");
      queryClient.invalidateQueries({ queryKey: ["admin-ai-settings"] });
      queryClient.invalidateQueries({ queryKey: ["ai-status"] });
    } catch {
      toast.error("Could not save AI settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold">LEVELUP AI</h1>
        <p className="text-sm text-muted-foreground">
          Configure the research assistant and monitor usage. API keys are stored securely on the
          server and never shown here.
        </p>
      </div>

      <section className="surface-panel p-6">
        <h2 className="text-base font-semibold">Settings</h2>
        {settings.isLoading ? (
          <Skeleton className="mt-4 h-48 w-full" />
        ) : (
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-4 sm:col-span-2">
              <div>
                <Label>AI assistant enabled</Label>
                <p className="text-xs text-muted-foreground">
                  When off, members see “LEVELUP AI is temporarily unavailable.”
                </p>
              </div>
              <Switch
                checked={form.enabled}
                onCheckedChange={(enabled) => setForm((f) => ({ ...f, enabled }))}
              />
            </div>

            <div>
              <Label htmlFor="model">Model</Label>
              <Input
                id="model"
                list="ai-models"
                value={form.model}
                onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
              />
              <datalist id="ai-models">
                {MODELS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <Label htmlFor="maxTokens">Maximum answer length (tokens)</Label>
              <Input
                id="maxTokens"
                type="number"
                min={200}
                max={8000}
                value={form.maxOutputTokens}
                onChange={(e) =>
                  setForm((f) => ({ ...f, maxOutputTokens: Number(e.target.value) }))
                }
              />
            </div>

            <div>
              <Label htmlFor="userLimit">Daily limit — members</Label>
              <Input
                id="userLimit"
                type="number"
                min={1}
                max={500}
                value={form.userDailyLimit}
                onChange={(e) => setForm((f) => ({ ...f, userDailyLimit: Number(e.target.value) }))}
              />
            </div>

            <div>
              <Label htmlFor="adminLimit">Daily limit — administrators</Label>
              <Input
                id="adminLimit"
                type="number"
                min={1}
                max={5000}
                value={form.adminDailyLimit}
                onChange={(e) => setForm((f) => ({ ...f, adminDailyLimit: Number(e.target.value) }))}
              />
            </div>

            <div className="sm:col-span-2">
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save settings"}
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="surface-panel p-6">
        <h2 className="text-base font-semibold">Usage analytics</h2>
        {analytics.isLoading ? (
          <Skeleton className="mt-4 h-24 w-full" />
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Stat label="Total requests" value={analytics.data?.total ?? 0} />
            <Stat label="Requests today" value={analytics.data?.today ?? 0} />
            <Stat label="Requests this month" value={analytics.data?.month ?? 0} />
            <Stat label="Active AI users" value={analytics.data?.activeUsers ?? 0} />
            <Stat label="Average per user" value={analytics.data?.averagePerUser ?? 0} />
            <Stat
              label="Most active day"
              value={
                analytics.data?.busiestDay
                  ? `${analytics.data.busiestDay} (${analytics.data.busiestCount})`
                  : "—"
              }
            />
          </div>
        )}
        <p className="mt-4 text-xs text-muted-foreground">
          Only aggregate counts are shown. Private conversation content is never visible to
          administrators.
        </p>
      </section>

      <MediaSection />
    </div>
  );
}

function MediaSection() {
  const queryClient = useQueryClient();
  const getFn = useServerFn(adminGetMediaSettings);
  const updateFn = useServerFn(adminUpdateMediaSettings);
  const statsFn = useServerFn(adminMediaAnalytics);

  const settings = useQuery({ queryKey: ["admin-media-settings"], queryFn: () => getFn({}) });
  const stats = useQuery({ queryKey: ["admin-media-analytics"], queryFn: () => statsFn({}) });
  const [form, setForm] = useState({
    imageEnabled: true,
    imageDailyLimit: 10,
    imageMaxPerRequest: 2,
    imageMaxQuality: "high",
    imageDownload: "all_users",
    videoEnabled: true,
    videoDailyLimit: 3,
    videoMaxDurationSeconds: 40,
    videoMaxConcurrent: 1,
    videoMaxQuality: "720p",
    videoDownload: "all_users",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);

  async function save() {
    setSaving(true);
    try {
      await updateFn({ data: form });
      toast.success("Media settings saved");
      queryClient.invalidateQueries({ queryKey: ["admin-media-settings"] });
      queryClient.invalidateQueries({ queryKey: ["ai-media-caps"] });
    } catch {
      toast.error("Could not save media settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="surface-panel p-6">
        <h2 className="text-base font-semibold">Image &amp; video generation</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          The configured video provider generates up to 40 seconds per video, so longer durations
          cannot be offered to members.
        </p>
        {settings.isLoading ? (
          <Skeleton className="mt-4 h-48 w-full" />
        ) : (
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-4">
              <Label>Image generation enabled</Label>
              <Switch
                checked={form.imageEnabled}
                onCheckedChange={(imageEnabled) => setForm((f) => ({ ...f, imageEnabled }))}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label>Video generation enabled</Label>
              <Switch
                checked={form.videoEnabled}
                onCheckedChange={(videoEnabled) => setForm((f) => ({ ...f, videoEnabled }))}
              />
            </div>

            <div>
              <Label htmlFor="imgLimit">Images per user per day</Label>
              <Input
                id="imgLimit"
                type="number"
                min={1}
                max={200}
                value={form.imageDailyLimit}
                onChange={(e) => setForm((f) => ({ ...f, imageDailyLimit: Number(e.target.value) }))}
              />
            </div>
            <div>
              <Label htmlFor="imgPer">Images per request</Label>
              <Input
                id="imgPer"
                type="number"
                min={1}
                max={4}
                value={form.imageMaxPerRequest}
                onChange={(e) =>
                  setForm((f) => ({ ...f, imageMaxPerRequest: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <Label htmlFor="vidLimit">Videos per user per day</Label>
              <Input
                id="vidLimit"
                type="number"
                min={1}
                max={50}
                value={form.videoDailyLimit}
                onChange={(e) => setForm((f) => ({ ...f, videoDailyLimit: Number(e.target.value) }))}
              />
            </div>
            <div>
              <Label htmlFor="vidDur">Maximum video length (seconds)</Label>
              <Input
                id="vidDur"
                type="number"
                min={3}
                max={40}
                value={form.videoMaxDurationSeconds}
                onChange={(e) =>
                  setForm((f) => ({ ...f, videoMaxDurationSeconds: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <Label htmlFor="vidConc">Concurrent videos per user</Label>
              <Input
                id="vidConc"
                type="number"
                min={1}
                max={5}
                value={form.videoMaxConcurrent}
                onChange={(e) =>
                  setForm((f) => ({ ...f, videoMaxConcurrent: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <Label htmlFor="vidQ">Maximum video resolution</Label>
              <Input
                id="vidQ"
                list="video-qualities"
                value={form.videoMaxQuality}
                onChange={(e) => setForm((f) => ({ ...f, videoMaxQuality: e.target.value }))}
              />
              <datalist id="video-qualities">
                {["360p", "720p", "1080p"].map((q) => (
                  <option key={q} value={q} />
                ))}
              </datalist>
            </div>
            <div>
              <Label htmlFor="imgDl">Image downloads</Label>
              <Input
                id="imgDl"
                list="download-modes"
                value={form.imageDownload}
                onChange={(e) => setForm((f) => ({ ...f, imageDownload: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="vidDl">Video downloads</Label>
              <Input
                id="vidDl"
                list="download-modes"
                value={form.videoDownload}
                onChange={(e) => setForm((f) => ({ ...f, videoDownload: e.target.value }))}
              />
              <datalist id="download-modes">
                {["all_users", "admin_only", "disabled"].map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2">
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save media settings"}
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="surface-panel p-6">
        <h2 className="text-base font-semibold">Media analytics</h2>
        {stats.isLoading ? (
          <Skeleton className="mt-4 h-24 w-full" />
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Stat label="Images generated" value={stats.data?.images ?? 0} />
            <Stat label="Videos requested" value={stats.data?.videosRequested ?? 0} />
            <Stat label="Videos completed" value={stats.data?.videosCompleted ?? 0} />
            <Stat label="Videos failed" value={stats.data?.videosFailed ?? 0} />
            <Stat label="Active video jobs" value={stats.data?.activeJobs ?? 0} />
            <Stat label="Average video length" value={`${stats.data?.averageVideoSeconds ?? 0}s`} />
          </div>
        )}
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-border p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
}
