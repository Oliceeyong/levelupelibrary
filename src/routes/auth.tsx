import { createFileRoute, useNavigate, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { safeAuthError } from "@/lib/auth-errors";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — LEVELUP E-Library" },
      {
        name: "description",
        content: "Sign in or create your LEVELUP E-Library account to access research resources.",
      },
      { property: "og:title", content: "Sign in — LEVELUP E-Library" },
      { property: "og:description", content: "Access the LEVELUP E-Library member area." },
    ],
  }),
  component: AuthRouteContent,
});

function AuthRouteContent() {
  const location = useLocation();
  return location.pathname === "/auth/callback" ? <Outlet /> : <AuthPage />;
}

function AuthPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/library", replace: true });
    });
  }, [navigate]);

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setBusy(false);
    if (error) {
      toast.error(safeAuthError(error, "signin"));
      return;
    }
    navigate({ to: "/library", replace: true });
  }

  async function register(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const gender = String(form.get("gender") ?? "");
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("password_confirmation") ?? "");
    if (!gender) {
      toast.error("Please select your gender");
      return;
    }
    if (password !== confirmation) {
      toast.error("Passwords do not match");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: String(form.get("email")),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: {
          full_name: String(form.get("full_name") ?? ""),
          gender,
          phone: String(form.get("phone") ?? ""),
          institution: String(form.get("institution") ?? ""),
          department: String(form.get("department") ?? ""),
          occupation: String(form.get("occupation") ?? ""),
        },
      },
    });
    setBusy(false);
    if (error) {
      toast.error(safeAuthError(error, "signup"));
      return;
    }
    if (data.session) {
      navigate({ to: "/library", replace: true });
      return;
    }
    setEmailSent(true);
  }

  async function google() {
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error("Google sign-in failed. Please try again.");
      return;
    }
    if (result.redirected) return;
    navigate({ to: "/library", replace: true });
  }

  async function forgotPassword(email: string) {
    if (!email) {
      toast.error("Enter your email address first");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) {
      toast.error(safeAuthError(error, "reset"));
      return;
    }
    toast.success("If an account exists for that address, a password reset link has been sent.");
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center px-5 py-4">
          <Link to="/" className="font-display text-lg font-bold">
            LEVELUP <span className="text-accent">E-LIBRARY</span>
          </Link>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          {emailSent ? (
            <div className="surface-panel p-8 text-center">
              <h1 className="text-xl font-bold">Confirm your email</h1>
              <p className="mt-3 text-sm text-muted-foreground">
                We sent you a confirmation link. Click it to activate your LEVELUP E-Library
                account, then sign in.
              </p>
              <Button className="mt-6 w-full" onClick={() => setEmailSent(false)}>
                Back to sign in
              </Button>
            </div>
          ) : (
            <Tabs defaultValue="signin" className="surface-panel p-6">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="signin">Sign in</TabsTrigger>
                <TabsTrigger value="register">Register</TabsTrigger>
              </TabsList>

              <TabsContent value="signin" className="mt-6">
                <form onSubmit={signIn} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="si-email">Email</Label>
                    <Input id="si-email" name="email" type="email" required autoComplete="email" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="si-password">Password</Label>
                    <Input
                      id="si-password"
                      name="password"
                      type="password"
                      required
                      autoComplete="current-password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={busy}>
                    {busy ? "Signing in…" : "Sign in"}
                  </Button>
                  <button
                    type="button"
                    className="w-full text-xs text-muted-foreground underline-offset-4 hover:underline"
                    onClick={() => {
                      const el = document.getElementById("si-email") as HTMLInputElement | null;
                      void forgotPassword(el?.value ?? "");
                    }}
                  >
                    Forgot your password?
                  </button>
                </form>
              </TabsContent>

              <TabsContent value="register" className="mt-6">
                <form onSubmit={register} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="full_name">Full name</Label>
                    <Input id="full_name" name="full_name" required />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-email">Email</Label>
                      <Input id="reg-email" name="email" type="email" required />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="gender">Gender</Label>
                      <Select name="gender">
                        <SelectTrigger id="gender">
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="male">Male</SelectItem>
                          <SelectItem value="female">Female</SelectItem>
                          <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="phone">Phone (optional)</Label>
                      <Input id="phone" name="phone" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="occupation">Occupation (optional)</Label>
                      <Input id="occupation" name="occupation" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="institution">Institution (optional)</Label>
                      <Input id="institution" name="institution" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="department">Department (optional)</Label>
                      <Input id="department" name="department" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-password">Password</Label>
                    <Input
                      id="reg-password"
                      name="password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="password_confirmation">Confirm password</Label>
                    <Input
                      id="password_confirmation"
                      name="password_confirmation"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={busy}>
                    {busy ? "Creating account…" : "Create account"}
                  </Button>
                </form>
              </TabsContent>

              <div className="mt-6">
                <div className="relative text-center text-xs text-muted-foreground">
                  <span className="relative z-10 bg-card px-2">or</span>
                  <span className="absolute left-0 top-1/2 h-px w-full bg-border" />
                </div>
                <Button variant="outline" className="mt-4 w-full" onClick={google}>
                  Continue with Google
                </Button>
              </div>
            </Tabs>
          )}
        </div>
      </div>
    </div>
  );
}
