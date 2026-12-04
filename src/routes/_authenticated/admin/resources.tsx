import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  adminDeleteResource,
  adminListResources,
  type AdminResourceRow,
} from "@/lib/admin.functions";
import { adminCreateResourceUpload, adminFinalizeResource } from "@/lib/resource-upload.functions";
import { ACCEPT_ATTR, checkResourceFile } from "@/lib/resource-formats";
import { uploadWithProgress } from "@/lib/direct-upload";
import { Progress } from "@/components/ui/progress";
import { listCategories } from "@/lib/library.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/admin/resources")({
  head: () => ({
    meta: [
      { title: "Manage resources — LEVELUP E-Library" },
      { name: "description", content: "Upload, publish and remove library resources." },
      { property: "og:title", content: "Manage resources — LEVELUP E-Library" },
      { property: "og:description", content: "Resource administration and uploads." },
    ],
  }),
  component: AdminResources,
});

type ResourceRow = AdminResourceRow;

function AdminResources() {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [stage, setStage] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState("none");
  const abortRef = useRef<AbortController | null>(null);

  const listFn = useServerFn(adminListResources);
  const prepareFn = useServerFn(adminCreateResourceUpload);
  const finalizeFn = useServerFn(adminFinalizeResource);
  const deleteFn = useServerFn(adminDeleteResource);
  const categoriesFn = useServerFn(listCategories);

  const resources = useQuery({ queryKey: ["admin-resources"], queryFn: () => listFn({}) });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => categoriesFn({}) });

  const remove = useMutation({
    mutationFn: (resourceId: string) => deleteFn({ data: { resourceId } }),
    onSuccess: () => {
      toast.success("Resource deleted");
      queryClient.invalidateQueries({ queryKey: ["admin-resources"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not delete resource"),
  });

  function checkPicked(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return setFileError(null);
    const r = checkResourceFile(f.name, f.type, f.size);
    setFileError(r.ok ? null : r.error);
  }

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const file = fd.get("file");
    const cover = fd.get("cover");
    if (!(file instanceof File) || file.size === 0) {
      toast.error("Choose a file");
      return;
    }
    const local = checkResourceFile(file.name, file.type, file.size);
    if (!local.ok) {
      toast.error(local.error);
      return;
    }
    const coverFile = cover instanceof File && cover.size > 0 ? cover : null;

    setUploading(true);
    setProgress(0);
    setStage("Preparing…");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const slot = await prepareFn({
        data: {
          file: { name: file.name, type: file.type, size: file.size },
          cover: coverFile
            ? { name: coverFile.name, type: coverFile.type, size: coverFile.size }
            : null,
        },
      });
      setStage("Uploading…");
      const total = file.size + (coverFile?.size ?? 0);
      let fileDone = 0;
      let coverDone = 0;
      const report = () => setProgress((fileDone + coverDone) / total);
      await Promise.all([
        uploadWithProgress(
          slot.file.signedUrl,
          file,
          slot.mime,
          (f) => {
            fileDone = f * file.size;
            report();
          },
          ctrl.signal,
        ),
        slot.cover && coverFile
          ? uploadWithProgress(
              slot.cover.signedUrl,
              coverFile,
              slot.cover.mime,
              (f) => {
                coverDone = f * coverFile.size;
                report();
              },
              ctrl.signal,
            )
          : Promise.resolve(),
      ]);
      setStage("Saving…");
      await finalizeFn({
        data: {
          resourceId: slot.resourceId,
          filePath: slot.file.path,
          coverPath: slot.cover?.path ?? null,
          fileName: file.name,
          fileType: file.type,
          fileSize: file.size,
          title: String(fd.get("title") ?? ""),
          author: String(fd.get("author") ?? ""),
          description: String(fd.get("description") ?? ""),
          categoryId: categoryId !== "none" ? categoryId : null,
          tags: String(fd.get("tags") ?? "")
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean)
            .slice(0, 20),
          isPublished: true,
        },
      });
      toast.success("Resource uploaded and published");
      form.reset();
      setCategoryId("none");
      queryClient.invalidateQueries({ queryKey: ["admin-resources"] });
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploading(false);
      setProgress(null);
      setStage("");
      abortRef.current = null;
    }
  }

  const rows = (resources.data ?? []) as ResourceRow[];

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">Resources</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Files are stored privately. Access is granted per resource.
        </p>
      </div>

      <form onSubmit={upload} className="surface-panel space-y-4 p-6">
        <h2 className="text-base font-semibold">Upload a resource</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="title">Title</Label>
            <Input id="title" name="title" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="author">Author</Label>
            <Input id="author" name="author" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="category">Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger id="category">
                <SelectValue placeholder="Uncategorised" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Uncategorised</SelectItem>
                {(categories.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">Description</Label>
          <Textarea id="description" name="description" rows={3} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tags">Tags</Label>
          <Input id="tags" name="tags" placeholder="Separate tags with commas" />
          <p className="text-xs text-muted-foreground">
            Up to 20 tags; each tag can be 50 characters.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="file">File</Label>
            <Input
              id="file"
              name="file"
              type="file"
              required
              accept={ACCEPT_ATTR}
              onChange={checkPicked}
            />
            {fileError ? (
              <p className="text-xs text-destructive">{fileError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                PDF, Word, PowerPoint, Excel, TXT/CSV, EPUB, images, audio, video, ZIP. Up to 2 GB
                (videos 5 GB).
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cover">Cover image (optional)</Label>
            <Input
              id="cover"
              name="cover"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
            />
          </div>
        </div>
        {progress !== null && (
          <div className="space-y-1">
            <Progress value={Math.round(progress * 100)} />
            <p className="text-xs text-muted-foreground">
              {stage} {stage === "Uploading…" ? `${Math.round(progress * 100)}%` : ""}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={uploading || !!fileError}>
            {uploading ? stage || "Uploading…" : "Upload resource"}
          </Button>
          {uploading && (
            <Button type="button" variant="outline" onClick={() => abortRef.current?.abort()}>
              Cancel
            </Button>
          )}
        </div>
      </form>

      <section>
        <h2 className="text-base font-semibold">All resources</h2>
        {resources.isLoading ? (
          <Skeleton className="mt-4 h-48 rounded-xl" />
        ) : (
          <ul className="mt-4 space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="surface-panel flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{r.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.author || "Unknown author"} · {r.resource_type}
                  </p>
                  {r.tags?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {r.tags.map((tag) => (
                        <Badge key={tag} variant="outline">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                <Badge variant={r.is_published ? "default" : "secondary"}>
                  {r.is_published ? "published" : "draft"}
                </Badge>
                <Button asChild size="sm" variant="outline">
                  <Link to="/admin/resource-access/$id" params={{ id: r.id }}>
                    Access
                  </Link>
                </Button>
                <Button size="sm" variant="destructive" onClick={() => remove.mutate(r.id)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
