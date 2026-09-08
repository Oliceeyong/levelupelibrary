import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { listMyCreations } from "@/lib/media.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authenticated/creations")({
  head: () => ({
    meta: [
      { title: "My AI creations — LEVELUP E-Library" },
      {
        name: "description",
        content: "Watch and revisit the images and videos you generated with the LEVELUP AI assistant.",
      },
      { property: "og:title", content: "My AI creations — LEVELUP E-Library" },
      { property: "og:description", content: "Your generated AI images and videos in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CreationsPage,
});

function CreationsPage() {
  const listFn = useServerFn(listMyCreations);
  const [kind, setKind] = useState<"all" | "image" | "video">("all");
  const { data, isLoading } = useQuery({
    queryKey: ["my-creations", kind],
    queryFn: () => listFn({ data: { kind } }),
    refetchInterval: 20000,
  });

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold">My AI creations</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything you generated in AI Research. Videos play here; saving a copy depends on the
          administrator's settings.
        </p>
      </header>

      <Tabs value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="image">Images</TabsTrigger>
          <TabsTrigger value="video">Videos</TabsTrigger>
        </TabsList>
      </Tabs>

      {isLoading && <Skeleton className="mt-6 h-64 w-full rounded-xl" />}
      {!isLoading && !data?.length && (
        <p className="mt-6 text-sm text-muted-foreground">
          Nothing yet — generate an image or video from the AI Research page.
        </p>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((item) => (
          <article key={item.id} className="surface-panel overflow-hidden p-3">
            {item.url && item.kind === "image" && (
              <img src={item.url} alt={item.prompt} className="w-full rounded-lg" loading="lazy" />
            )}
            {item.url && item.kind === "video" && (
              <video src={item.url} controls className="w-full rounded-lg" />
            )}
            {!item.url && (
              <div className="flex h-32 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">
                {item.status === "failed" ? "Generation failed" : "Still generating…"}
              </div>
            )}
            <p className="mt-2 line-clamp-2 text-sm">{item.prompt}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{item.kind}</Badge>
              {item.duration_seconds ? <Badge variant="outline">{item.duration_seconds}s</Badge> : null}
              <span className="text-xs text-muted-foreground">
                {new Date(item.created_at).toLocaleDateString()}
              </span>
              {item.url && item.canDownload && (
                <Button asChild size="sm" variant="ghost" className="ml-auto">
                  <a href={item.url} download>
                    <Download className="h-4 w-4" />
                  </a>
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
