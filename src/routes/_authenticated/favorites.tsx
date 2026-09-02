import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listMyFavorites } from "@/lib/library.functions";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/favorites")({
  head: () => ({
    meta: [
      { title: "Favorites — LEVELUP E-Library" },
      { name: "description", content: "Resources you saved in LEVELUP E-Library." },
      { property: "og:title", content: "Favorites — LEVELUP E-Library" },
      { property: "og:description", content: "Your saved research resources." },
    ],
  }),
  component: FavoritesPage,
});

type FavRow = {
  resource_id: string;
  resources: { id: string; title: string; author: string | null; resource_type: string } | null;
};

function FavoritesPage() {
  const fn = useServerFn(listMyFavorites);
  const { data, isLoading } = useQuery({ queryKey: ["favorites"], queryFn: () => fn({}) });
  const rows = (data ?? []) as unknown as FavRow[];

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-bold md:text-3xl">Favorites</h1>
      {isLoading ? (
        <Skeleton className="mt-6 h-32 rounded-xl" />
      ) : rows.length === 0 ? (
        <p className="surface-panel mt-6 p-10 text-center text-sm text-muted-foreground">
          You haven't saved any resources yet.
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((r) =>
            r.resources ? (
              <li key={r.resource_id} className="surface-panel p-4">
                <Link
                  to="/library/$id"
                  params={{ id: r.resources.id }}
                  className="font-semibold hover:text-accent"
                >
                  {r.resources.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {r.resources.author || "Unknown author"} · {r.resources.resource_type}
                </p>
              </li>
            ) : null,
          )}
        </ul>
      )}
    </div>
  );
}
