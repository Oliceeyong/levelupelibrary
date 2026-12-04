import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Download, Eye, Heart, Lock } from "lucide-react";
import { toast } from "sonner";
import { getResource, toggleFavorite } from "@/lib/library.functions";
import {
  requestSignedDownload,
  requestDownloadAccess,
  getResourceViewUrl,
} from "@/lib/downloads.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ResourceDiscussion } from "@/components/ResourceDiscussion";

export const Route = createFileRoute("/_authenticated/library/$id")({
  head: () => ({
    meta: [
      { title: "Resource — LEVELUP E-Library" },
      {
        name: "description",
        content: "Resource details and download access in LEVELUP E-Library.",
      },
      { property: "og:title", content: "Resource — LEVELUP E-Library" },
      { property: "og:description", content: "Resource details and controlled download access." },
    ],
  }),
  component: ResourcePage,
});

function ResourcePage() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const getResourceFn = useServerFn(getResource);
  const favFn = useServerFn(toggleFavorite);
  const signFn = useServerFn(requestSignedDownload);
  const askFn = useServerFn(requestDownloadAccess);

  const { data, isLoading } = useQuery({
    queryKey: ["resource", id],
    queryFn: () => getResourceFn({ data: { id } }),
  });

  const favorite = useMutation({
    mutationFn: () => favFn({ data: { resourceId: id } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resource", id] }),
  });

  const download = useMutation({
    mutationFn: () => signFn({ data: { resourceId: id } }),
    onSuccess: (res: { url: string }) => {
      window.open(res.url, "_blank", "noopener");
      queryClient.invalidateQueries({ queryKey: ["my-downloads"] });
    },
    onError: (e: Error) => toast.error(e.message || "Download not authorised"),
  });

  const askAccess = useMutation({
    mutationFn: () => askFn({ data: { resourceId: id } }),
    onSuccess: () => {
      toast.success("Access request submitted for review.");
      queryClient.invalidateQueries({ queryKey: ["resource", id] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not submit request"),
  });

  if (isLoading) return <Skeleton className="h-64 w-full max-w-3xl rounded-xl" />;
  if (!data) return <p className="text-sm text-muted-foreground">Resource not found.</p>;

  const { resource, canDownload, isFavorite, requestStatus } = data;

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        to="/library"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to library
      </Link>

      <div className="surface-panel mt-4 p-6 md:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{resource.resource_type}</Badge>
          {resource.is_featured && <Badge>Featured</Badge>}
        </div>
        <h1 className="mt-3 text-2xl font-bold md:text-3xl">{resource.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {resource.author || "Unknown author"} ·{" "}
          {new Date(resource.created_at as string).toLocaleDateString()}
        </p>
        <p className="mt-5 whitespace-pre-wrap text-sm leading-relaxed">{resource.description}</p>
        {resource.tags?.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Resource tags">
            {resource.tags.map((tag: string) => (
              <Badge key={tag} variant="outline">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          {canDownload ? (
            <Button onClick={() => download.mutate()} disabled={download.isPending}>
              <Download data-icon="inline-start" />
              {download.isPending ? "Preparing…" : "DOWNLOAD CONTENT"}
            </Button>
          ) : (
            <Button asChild>
              <Link to="/membership">
                <Lock data-icon="inline-start" /> DOWNLOAD CONTENT
              </Link>
            </Button>
          )}
          {!canDownload && requestStatus === "pending" ? (
            <Button disabled variant="secondary">
              Request pending review
            </Button>
          ) : !canDownload ? (
            <Button
              variant="outline"
              onClick={() => askAccess.mutate()}
              disabled={askAccess.isPending}
            >
              Request download access
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => favorite.mutate()}>
            <Heart
              data-icon="inline-start"
              className={isFavorite ? "fill-current text-accent" : ""}
            />
            {isFavorite ? "Saved" : "Save"}
          </Button>
        </div>

        <ResourceViewer id={id} kind={resource.resource_type as string} title={resource.title} />
        <ResourceDiscussion resourceId={id} />
      </div>
    </div>
  );
}

function ResourceViewer({ id, kind, title }: { id: string; kind: string; title: string }) {
  const viewFn = useServerFn(getResourceViewUrl);
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["resource-view", id],
    queryFn: () => viewFn({ data: { resourceId: id } }),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  });

  return (
    <section className="mt-8 border-t border-border pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold">Read or watch here</h2>
        <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)}>
          <Eye className="mr-2 h-4 w-4" /> {open ? "Hide" : "Open"}
        </Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Viewing is open to every active member. Saving a copy still needs download permission.
      </p>
      {open && (
        <div className="mt-4">
          {isLoading && <Skeleton className="h-72 w-full rounded-lg" />}
          {data?.url && kind === "video" && (
            <video
              src={data.url}
              controls
              controlsList="nodownload"
              aria-label={title}
              className="w-full rounded-lg"
            />
          )}
          {data?.url && kind === "audio" && (
            <audio src={data.url} controls aria-label={title} className="w-full" />
          )}
          {data?.url && kind === "image" && (
            <img
              src={data.url}
              alt={title}
              className="max-h-[70vh] w-full rounded-lg object-contain"
              loading="lazy"
            />
          )}
          {data?.url && kind === "pdf" && (
            <iframe
              src={`${data.url}#toolbar=0`}
              title={`${title} PDF preview`}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="h-[70vh] w-full rounded-lg border border-border"
            />
          )}
          {data?.url && !["video", "audio", "image", "pdf"].includes(kind) && (
            <p className="text-sm text-muted-foreground">
              This file format does not have an inline preview here. Use DOWNLOAD CONTENT above to
              open the original file with a compatible app.
            </p>
          )}
          {!isLoading && !data?.url && (
            <p className="text-sm text-muted-foreground">This file cannot be previewed.</p>
          )}
        </div>
      )}
    </section>
  );
}
