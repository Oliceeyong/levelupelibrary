import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({ meta: [{ title: "Confirming account — LEVELUP E-Library" }] }),
  component: AuthCallback,
});

function AuthCallback() {
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    if (!code) {
      setFailed(true);
      return;
    }

    void supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
      if (error) {
        setFailed(true);
        return;
      }
      navigate({ to: "/library", replace: true });
    });
  }, [navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5">
      <section className="surface-panel w-full max-w-md p-8 text-center">
        <h1 className="text-xl font-bold">
          {failed ? "Confirmation link expired" : "Confirming your account"}
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {failed
            ? "Request a new confirmation email or sign in if your account is already active."
            : "Please wait while we securely confirm your email address."}
        </p>
        {failed && (
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">Return to sign in</Link>
          </Button>
        )}
      </section>
    </main>
  );
}
