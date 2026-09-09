import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getMyProfile, updateMyProfile } from "@/lib/library.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile — LEVELUP E-Library" },
      { name: "description", content: "Manage your LEVELUP E-Library profile details." },
      { property: "og:title", content: "Profile — LEVELUP E-Library" },
      { property: "og:description", content: "Manage your member profile." },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const queryClient = useQueryClient();
  const profileFn = useServerFn(getMyProfile);
  const updateFn = useServerFn(updateMyProfile);
  const { data: profile, isLoading } = useQuery({
    queryKey: ["my-profile"],
    queryFn: () => profileFn({}),
  });

  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => updateFn({ data: values }),
    onSuccess: () => {
      toast.success("Profile updated");
      queryClient.invalidateQueries({ queryKey: ["my-profile"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not update profile"),
  });

  if (isLoading || !profile) return <Skeleton className="h-80 w-full max-w-2xl rounded-xl" />;

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold md:text-3xl">Profile</h1>
      <div className="mt-2 flex gap-2">
        <Badge variant="secondary">{profile.role}</Badge>
        <Badge variant={profile.status === "active" ? "default" : "destructive"}>
          {profile.status}
        </Badge>
      </div>

      <form
        className="surface-panel mt-6 space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save.mutate({
            full_name: String(f.get("full_name") ?? ""),
            phone: String(f.get("phone") ?? ""),
            institution: String(f.get("institution") ?? ""),
            department: String(f.get("department") ?? ""),
            occupation: String(f.get("occupation") ?? ""),
          });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="levelup_email">LEVELUP address</Label>
          <Input id="levelup_email" value={profile.levelup_email ?? ""} disabled />
          <p className="text-xs text-muted-foreground">
            Your permanent in-platform address for LEVELUP Email. It is used to message other
            members inside the app, not for mail from the public internet.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">Sign-in email</Label>
          <Input id="email" value={profile.email ?? ""} disabled />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="full_name">Full name</Label>
          <Input id="full_name" name="full_name" defaultValue={profile.full_name ?? ""} required />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" name="phone" defaultValue={profile.phone ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="occupation">Occupation</Label>
            <Input id="occupation" name="occupation" defaultValue={profile.occupation ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="institution">Institution</Label>
            <Input id="institution" name="institution" defaultValue={profile.institution ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="department">Department</Label>
            <Input id="department" name="department" defaultValue={profile.department ?? ""} />
          </div>
        </div>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save changes"}
        </Button>
      </form>
    </div>
  );
}
