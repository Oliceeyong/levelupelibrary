import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BookOpen, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LEVELUP E-Library — Secure Digital Research Library" },
      {
        name: "description",
        content:
          "Browse curated academic resources, request controlled download access and research faster with the LEVELUP AI assistant.",
      },
      { property: "og:title", content: "LEVELUP E-Library" },
      {
        property: "og:description",
        content: "Curated academic resources, controlled downloads and an AI research assistant.",
      },
    ],
  }),
  component: Landing,
});

const features = [
  {
    icon: BookOpen,
    title: "Curated collection",
    body: "Documents, papers, images and lecture videos organised by category and searchable in seconds.",
  },
  {
    icon: ShieldCheck,
    title: "Controlled downloads",
    body: "Every file lives in private storage. Access is granted per user, per group, or on request.",
  },
  {
    icon: Sparkles,
    title: "AI research assistant",
    body: "Explore topics, clarify concepts and structure your work — without invented citations.",
  },
  {
    icon: Users,
    title: "Group access",
    body: "Administrators authorise whole cohorts at once; access follows membership automatically.",
  },
];

function Landing() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_e, session) =>
      setSignedIn(Boolean(session)),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <span className="font-display text-lg font-bold tracking-tight">
            LEVELUP <span className="text-accent">E-LIBRARY</span>
          </span>
          {signedIn ? (
            <Button asChild size="sm">
              <Link to="/library">Enter library</Link>
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button asChild variant="ghost" size="sm">
                <Link to="/auth">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/auth">Create account</Link>
              </Button>
            </div>
          )}
        </div>
      </header>

      <section className="hero-gradient">
        <div className="mx-auto max-w-6xl px-5 py-20 text-primary-foreground md:py-28">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-accent">
            Digital research library
          </p>
          <h1 className="mt-4 max-w-2xl text-4xl font-bold leading-tight md:text-6xl">
            Knowledge, secured and shared with intent.
          </h1>
          <p className="mt-5 max-w-xl text-base opacity-85 md:text-lg">
            LEVELUP E-Library gives students, researchers and institutions a protected home for
            academic material — with permission-based downloads and an AI assistant built for
            honest research.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="secondary">
              <Link to={signedIn ? "/library" : "/auth"}>
                {signedIn ? "Go to library" : "Get started"}
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10"
            >
              <Link to="/auth">Member sign in</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="text-2xl font-bold md:text-3xl">Built for serious study</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <div key={f.title} className="surface-panel p-5">
              <f.icon className="h-6 w-6 text-accent" aria-hidden />
              <h3 className="mt-3 text-base font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-border py-8">
        <div className="mx-auto max-w-6xl px-5 text-sm text-muted-foreground">
          © {new Date().getFullYear()} LEVELUP E-Library. All rights reserved.
        </div>
      </footer>
    </div>
  );
}
