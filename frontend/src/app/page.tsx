"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { fetchCurrentUser, fetchSetupStatus } from "@/lib/api";

export default function RootPage() {
  const router = useRouter();
  const { branding } = useAppPreferences();

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const user = await fetchCurrentUser(controller.signal);
        router.replace(user.dashboard_path);
        return;
      } catch {
        // Not signed in yet; check whether first-time HOD setup is needed.
      }
      try {
        const setup = await fetchSetupStatus(controller.signal);
        router.replace(setup.needs_setup ? "/setup" : "/login");
      } catch {
        if (!controller.signal.aborted) {
          router.replace("/login");
        }
      }
    })();
    return () => controller.abort();
  }, [router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f4f6f9] text-slate-600">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0f2544] text-white shadow-sm">
        <ShieldCheck className="h-7 w-7 text-sky-300" aria-hidden="true" />
      </div>
      <p className="mt-4 text-sm font-medium text-slate-700">Loading {branding.project_name}...</p>
    </div>
  );
}
