import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { ReactNode } from "react";
import {
  BookOpen,
  CreditCard,
  Download,
  Gift,
  Heart,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Send,
  Users,
  Shield,
  Sparkles,
  User,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getMyProfile } from "@/lib/library.functions";
import { NotificationBell } from "@/components/NotificationBell";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const memberLinks = [
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/research", label: "AI Research", icon: Sparkles },
  { to: "/creations", label: "My AI creations", icon: Images },
  { to: "/forum", label: "Forum", icon: MessageSquare },
  { to: "/communities", label: "Groups", icon: Users },
  { to: "/messages", label: "Email", icon: Send },
  { to: "/favorites", label: "Favorites", icon: Heart },
  { to: "/downloads", label: "My downloads", icon: Download },
  { to: "/rewards", label: "Contribute & rewards", icon: Gift },
  { to: "/membership", label: "Membership", icon: CreditCard },
  { to: "/profile", label: "Profile", icon: User },
] as const;

const adminLinks = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { to: "/admin/users", label: "Users & groups", icon: Shield },
  { to: "/admin/resources", label: "Resources", icon: BookOpen },
  { to: "/admin/requests", label: "Requests", icon: Download },
  { to: "/admin/payments", label: "Payments & codes", icon: CreditCard },
  { to: "/admin/rewards", label: "Contributions", icon: Gift },
  { to: "/admin/ai", label: "AI settings", icon: Sparkles },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const profileFn = useServerFn(getMyProfile);
  const { data: profile } = useQuery({ queryKey: ["my-profile"], queryFn: () => profileFn({}) });
  const isAdmin = profile?.role === "admin";

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col bg-sidebar p-5 text-sidebar-foreground lg:flex">
        <Nav isAdmin={isAdmin} name={profile?.full_name ?? ""} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 bg-sidebar p-5 text-sidebar-foreground">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <Nav isAdmin={isAdmin} name={profile?.full_name ?? ""} />
            </SheetContent>
          </Sheet>
          <span className="font-display text-base font-bold lg:hidden">
            LEVELUP <span className="text-accent">E-LIBRARY</span>
          </span>
          <div className="ml-auto">
            <NotificationBell />
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}

function Nav({ isAdmin, name }: { isAdmin: boolean; name: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex h-full flex-col">
      <Link to="/library" className="font-display text-lg font-bold">
        LEVELUP <span className="text-sidebar-primary">E-LIBRARY</span>
      </Link>
      <p className="mt-1 truncate text-xs opacity-70">{name}</p>

      <nav className="mt-8 space-y-1">
        {memberLinks.map((l) => (
          <NavItem key={l.to} {...l} active={pathname === l.to} />
        ))}
      </nav>

      {isAdmin && (
        <>
          <p className="mt-8 px-3 text-[0.65rem] font-semibold uppercase tracking-widest opacity-60">
            Administration
          </p>
          <nav className="mt-2 space-y-1">
            {adminLinks.map((l) => (
              <NavItem key={l.to} {...l} active={pathname === l.to} />
            ))}
          </nav>
        </>
      )}

      <button
        onClick={signOut}
        className="mt-auto flex items-center gap-3 rounded-md px-3 py-2 text-sm opacity-80 transition hover:bg-sidebar-accent hover:opacity-100"
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
    </div>
  );
}

function NavItem({
  to,
  label,
  icon: Icon,
  active,
}: {
  to: string;
  label: string;
  icon: typeof BookOpen;
  active: boolean;
}) {
  return (
    <Link
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      to={to as any}
      className={cn(
        "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition",
        active
          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
          : "opacity-80 hover:bg-sidebar-accent hover:opacity-100",
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </Link>
  );
}
