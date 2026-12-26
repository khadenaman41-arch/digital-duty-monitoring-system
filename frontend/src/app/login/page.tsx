"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { PasswordInput } from "@/components/password-input";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { fetchCurrentUser, fetchSetupStatus, loginWithCredentials } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const { branding } = useAppPreferences();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const me = await fetchCurrentUser(controller.signal);
        router.replace(me.dashboard_path);
        return;
      } catch {
        // Proceed to login screen.
      }
      try {
        const setup = await fetchSetupStatus(controller.signal);
        if (!controller.signal.aborted) {
          setNeedsSetup(setup.needs_setup);
        }
      } catch {
        // Keep login visible if backend is still starting.
      }
    })();
    return () => controller.abort();
  }, [router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await loginWithCredentials({ login_id: loginId.trim(), password });
      router.replace(res.redirect_to);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#f4f6f9] px-4 py-10">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0f2544] shadow-md">
            <ShieldCheck className="h-8 w-8 text-sky-300" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#0f2544]">{branding.project_name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {branding.tagline}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">
            Authorized portal for HOD, ZI, and GI accounts.
          </p>

          {needsSetup && (
            <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
              No HOD account is configured yet.{" "}
              <Link href="/setup" className="font-semibold underline underline-offset-2">
                Complete first-time HOD setup
              </Link>
              .
            </div>
          )}

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login_id" className="mb-1.5 block text-sm font-medium text-slate-700">
                User ID
              </label>
              <input
                id="login_id"
                name="login_id"
                type="text"
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                placeholder="Enter your User ID"
                autoComplete="username"
                required
                disabled={submitting}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs outline-none transition placeholder:text-slate-400 focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15 disabled:bg-slate-100"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">
                Password
              </label>
              <PasswordInput
                id="password"
                name="password"
                value={password}
                onChange={setPassword}
                placeholder="Enter your password"
                autoComplete="current-password"
                disabled={submitting}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f2544] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1a3a68] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2544]/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {submitting ? "Signing in..." : "Login"}
            </button>
          </form>
        </div>

        <div className="mt-4 flex justify-center">
          <InstallAppButton />
        </div>

        <p className="mt-4 text-center text-xs text-slate-500">
          Need assistance with your password? Contact your HOD.{" "}
          <Link href="/status" className="font-medium text-[#0f2544] hover:underline">
            System status
          </Link>
        </p>
      </div>
    </div>
  );
}
