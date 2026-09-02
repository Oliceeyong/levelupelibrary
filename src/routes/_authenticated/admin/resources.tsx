import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { adminDeleteResource, adminListResources, adminUploadResource } from "@/lib/admin.functions";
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

type ResourceRow = {
  id: string;
  title: string;
  author: string | null;
  resource_type: string;
  is_published: boolean;
  created_at: string;
};

function AdminResources() {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [type, setType] = useState("document");
  const [categoryId, setCategoryId] = useState("none");

  const listFn = useServerFn(adminListResources);
  const uploadFn = useServerFn(adminUploadResource);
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

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    fd.set("resource_type", type);
    if (categoryId !== "none") fd.set("category_id", categoryId);
    setUploading(true);
    try {
      await uploadFn({ data: fd });
      toast.success("Resource uploaded");
      form.reset();
      queryClient.invalidateQueries({ queryKey: ["admin-resources"] });
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploading(false);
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
          <div className="space-y-1.5">
            <Label htmlFor="type">Type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger id="type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="document">Document</SelectItem>
                <SelectItem value="video">Video</SelectItem>
                <SelectItem value="image">Image</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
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
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="file">File</Label>
            <Input id="file" name="file" type="file" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cover">Cover image (optional)</Label>
            <Input id="cover" name="cover" type="file" accept="image/*" />
          </div>
        </div>
        <Button type="submit" disabled={uploading}>
          {uploading ? "Uploading…" : "Upload resource"}
        </Button>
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
