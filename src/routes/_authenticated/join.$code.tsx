import { useEffect, useRef } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { joinByInviteCode } from "@/lib/community.functions";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/join/$code")({
  head: () => ({
    meta: [
      { title: "Join a group — LEVELUP E-Library" },
      { name: "description", content: "Accept a LEVELUP group invitation link and start chatting." },
      { property: "og:title", content: "Join a group — LEVELUP E-Library" },
      { property: "og:description", content: "Accept a LEVELUP group invitation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: JoinPage,
});

function JoinPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const joinFn = useServerFn(joinByInviteCode);
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    joinFn({ data: { code } })
      .then((res) => {
        toast.success("Welcome to the group");
        navigate({ to: "/community/$id", params: { id: res.id } });
      })
      .catch((e: Error) => {
        toast.error(e.message || "That invite link is not valid");
        navigate({ to: "/communities" });
      });
  }, [code, joinFn, navigate]);

  return (
    <div className="mx-auto max-w-md space-y-3">
      <h1 className="text-lg font-semibold">Joining group…</h1>
      <Skeleton className="h-24 w-full rounded-xl" />
    </div>
  );
}
