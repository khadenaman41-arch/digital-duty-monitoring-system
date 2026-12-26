"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { PasswordInput } from "@/components/password-input";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { fetchSetupStatus, setupInitialHod } from "@/lib/api";

export default function SetupPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [loginId, setLoginId] = useState("");
  const [fullName, setFullName] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetchSetupStatus(controller.signal);
        if (!res.needs_setup) {
          router.replace("/login");
          return;
        }
        setChecking(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not check setup status.");
        setChecking(false);
      }
    })();
    return () => controller.abort();
  }, [router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await setupInitialHod({
        login_id: loginId.trim(),
        full_name: fullName.trim(),
        password,
        contact_number: contactNumber.trim() || undefined,
      });
      router.replace(res.redirect_to);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Setup failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f6f9] text-sm text-slate-600">
        Checking initial setup status...
      </div>
    );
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
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#0f2544]">
            First-Time HOD Setup
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create the primary Head of Department account. This page locks automatically afterward.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
            <div>
              <label htmlFor="full_name" className="mb-1.5 block text-sm font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="full_name"
                type="text"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Enter HOD full name"
                autoComplete="name"
                required
                disabled={submitting}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
              />
            </div>

            <div>
              <label htmlFor="setup_login_id" className="mb-1.5 block text-sm font-medium text-slate-700">
                User ID
              </label>
              <input
                id="setup_login_id"
                type="text"
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                placeholder="e.g. hod_traffic"
                autoComplete="username"
                required
                minLength={3}
                disabled={submitting}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
              />
            </div>

            <div>
              <label htmlFor="contact_number" className="mb-1.5 block text-sm font-medium text-slate-700">
                Contact Number <span className="text-slate-400">(optional)</span>
              </label>
              <input
                id="contact_number"
                type="tel"
                value={contactNumber}
                onChange={(event) => setContactNumber(event.target.value)}
                placeholder="10-digit mobile number"
                autoComplete="tel"
                disabled={submitting}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
              />
            </div>

            <div>
              <label htmlFor="setup_password" className="mb-1.5 block text-sm font-medium text-slate-700">
                Password
              </label>
              <PasswordInput
                id="setup_password"
                name="password"
                value={password}
                onChange={setPassword}
                placeholder="Min 10 chars (A-Z, a-z, 0-9)"
                autoComplete="new-password"
                minLength={10}
                disabled={submitting}
              />
            </div>

            <div>
              <label
                htmlFor="confirm_password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Confirm Password
              </label>
              <PasswordInput
                id="confirm_password"
                name="confirm_password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Re-enter password"
                autoComplete="new-password"
                minLength={10}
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
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f2544] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1a3a68] disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {submitting ? "Creating HOD account..." : "Create HOD Account"}
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-slate-500">
          Already configured?{" "}
          <Link href="/login" className="font-medium text-[#0f2544] hover:underline">
            Go to Login
          </Link>
        </p>
      </div>
    </div>
  );
}
