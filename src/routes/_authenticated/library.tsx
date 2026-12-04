import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { FileText, Film, Image as ImageIcon, Search } from "lucide-react";
import { listCategories, listResources } from "@/lib/library.functions";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/library")({
  head: () => ({
    meta: [
      { title: "Library — LEVELUP E-Library" },
      { name: "description", content: "Browse and search the LEVELUP E-Library collection." },
      { property: "og:title", content: "Library — LEVELUP E-Library" },
      { property: "og:description", content: "Browse the curated research collection." },
    ],
  }),
  component: LibraryPage,
});

const typeIcon: Record<string, typeof FileText> = {
  document: FileText,
  video: Film,
  image: ImageIcon,
};

function LibraryPage() {
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [type, setType] = useState("all");

  const resourcesFn = useServerFn(listResources);
  const categoriesFn = useServerFn(listCategories);

  const { data: categories } = useQuery({
    queryKey: ["categories"],
    queryFn: () => categoriesFn({}),
  });
  const { data: resources, isLoading } = useQuery({
    queryKey: ["resources", search, categoryId, type],
    queryFn: () => {
      const filters: { search?: string; categoryId?: string; type?: string } = {};
      if (search) filters.search = search;
      if (categoryId !== "all") filters.categoryId = categoryId;
      if (type !== "all") filters.type = type;
      return resourcesFn({ data: filters });
    },
  });

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-bold md:text-3xl">Library</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Browse curated resources. Downloads require authorisation.
      </p>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by title or author"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger className="sm:w-48">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {(categories ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="sm:w-40">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="pdf">PDF</SelectItem>
            <SelectItem value="word">Word documents</SelectItem>
            <SelectItem value="presentation">Presentations</SelectItem>
            <SelectItem value="spreadsheet">Spreadsheets</SelectItem>
            <SelectItem value="text">Text / CSV</SelectItem>
            <SelectItem value="ebook">E-books</SelectItem>
            <SelectItem value="image">Images</SelectItem>
            <SelectItem value="audio">Audio</SelectItem>
            <SelectItem value="video">Videos</SelectItem>
            <SelectItem value="archive">Archives</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      ) : (resources ?? []).length === 0 ? (
        <div className="surface-panel mt-6 p-10 text-center text-sm text-muted-foreground">
          No resources match your search yet.
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(resources ?? []).map((r) => {
            const Icon = typeIcon[r.resource_type] ?? FileText;
            return (
              <Link
                key={r.id}
                to="/library/$id"
                params={{ id: r.id }}
                className="surface-panel group flex flex-col p-5 transition hover:shadow-[var(--shadow-raised)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <Icon className="h-5 w-5 text-accent" />
                  {r.is_featured && <Badge variant="secondary">Featured</Badge>}
                </div>
                <h2 className="mt-3 line-clamp-2 text-base font-semibold group-hover:text-accent">
                  {r.title}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">{r.author || "Unknown author"}</p>
                <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">{r.description}</p>
                {r.tags?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {r.tags.slice(0, 4).map((tag) => (
                      <Badge key={tag} variant="outline">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
