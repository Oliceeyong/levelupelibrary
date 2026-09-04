import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, ImageIcon, Video } from "lucide-react";
import { getMediaByIds, type MediaItem } from "@/lib/media.functions";
import { Markdown } from "@/components/ai/Markdown";
import { Button } from "@/components/ui/button";

const TOKEN = /::media:([0-9a-f-]{36})::/gi;

/** Renders an assistant message, expanding ::media:<id>:: tokens into real media cards. */
export function MediaMessage({ content }: { content: string }) {
  const ids = [...content.matchAll(TOKEN)].map((m) => m[1] ?? "").filter(Boolean);
  const text = content.replace(TOKEN, "").trim();
  const fetchMedia = useServerFn(getMediaByIds);

  const media = useQuery({
    queryKey: ["ai-media", ids.join(",")],
    queryFn: () => fetchMedia({ data: { ids } }),
    enabled: ids.length > 0,
    staleTime: 45 * 60 * 1000,
  });

  return (
    <div className="space-y-3">
      {text && <Markdown content={text} />}
      {ids.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {media.isLoading &&
            ids.map((id) => (
              <div key={id} className="aspect-video animate-pulse rounded-lg bg-background/60" />
            ))}
          {(media.data ?? []).map((item) => (
            <MediaCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

export function MediaCard({ item }: { item: MediaItem }) {
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-background">
      {item.url ? (
        item.kind === "image" ? (
          <img
            src={item.url}
            alt={item.prompt}
            loading="lazy"
            className="w-full bg-muted object-cover"
          />
        ) : (
          <video src={item.url} controls playsInline className="w-full bg-black" />
        )
      ) : (
        <div className="flex aspect-video items-center justify-center bg-muted text-muted-foreground">
          {item.kind === "image" ? (
            <ImageIcon className="h-6 w-6" />
          ) : (
            <Video className="h-6 w-6" />
          )}
        </div>
      )}
      <figcaption className="space-y-2 p-2">
        <p className="line-clamp-2 text-xs text-muted-foreground">{item.prompt}</p>
        <div className="flex items-center justify-between gap-2 text-[0.7rem] text-muted-foreground">
          <span>
            {item.kind === "video"
              ? `${item.duration_seconds ?? 0}s · ${item.quality ?? ""}`
              : `${item.aspect_ratio ?? ""} · ${item.quality ?? ""}`}
          </span>
          {item.canDownload && item.url && (
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
              <a href={item.url} download target="_blank" rel="noreferrer">
                <Download className="mr-1 h-3 w-3" /> Download
              </a>
            </Button>
          )}
        </div>
      </figcaption>
    </figure>
  );
}
