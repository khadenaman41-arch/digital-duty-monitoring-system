"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, ShieldCheck, UserCheck } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { PasswordInput } from "@/components/password-input";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  ApiError,
  changeOwnPassword,
  fetchCurrentUser,
  logoutSession,
  verifyRoleAccess,
} from "@/lib/api";
import type { UserPublic, UserRole } from "@/types/api";

const ROLE_LABELS: Record<UserRole, string> = {
  hod: "Head of Department (HOD)",
  zi: "Zonal In-charge (ZI)",
  gi: "Ground Inspector / Officer (GI)",
};

export function RoleDashboardShell({
  expectedRole,
  title,
  description,
}: {
  expectedRole: UserRole;
  title: string;
  description: string;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [user, setUser] = useState<UserPublic | null>(null);
  const [status, setStatus] = useState<"loading" | "authorized" | "unauthorized">("loading");
  const [error, setError] = useState<string | null>(null);

  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const me = await fetchCurrentUser(controller.signal);
        if (me.role !== expectedRole) {
          setError(`Access denied. Redirecting to your ${me.role.toUpperCase()} dashboard...`);
          setStatus("unauthorized");
          router.replace(me.dashboard_path);
          return;
        }
        await verifyRoleAccess(expectedRole, controller.signal);
        setUser(me);
        setStatus("authorized");
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof Error ? err.message : "Unauthorized access.");
        setStatus("unauthorized");
      }
    })();
    return () => controller.abort();
  }, [expectedRole, router]);

  async function handleLogout() {
    setLogoutBusy(true);
    try {
      await logoutSession();
      notify({ tone: "info", title: "Signed out", description: "Your session has ended." });
      router.replace("/login");
    } finally {
      setLogoutBusy(false);
    }
  }

  async function handlePasswordChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPwBusy(true);
    setPwError(null);
    try {
      const res = await changeOwnPassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      notify({ tone: "success", title: "Password updated", description: res.message });
      setCurrentPassword("");
      setNewPassword("");
      setPwModalOpen(false);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Could not change password.");
    } finally {
      setPwBusy(false);
    }
  }

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-[#f4f6f9] p-6">
        <PageLoader label="Verifying session and role permissions..." />
      </div>
    );
  }

  if (status === "unauthorized" || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f6f9] p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Access Restricted</h1>
          <p className="mt-2 text-sm text-slate-600">{error || "You cannot access this page."}</p>
          <Link
            href="/login"
            className="mt-5 inline-flex rounded-lg bg-[#0f2544] px-4 py-2 text-sm font-medium text-white hover:bg-[#1a3a68]"
          >
            Back to Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      user={user}
      title={title}
      subtitle={ROLE_LABELS[user.role]}
      onOpenPassword={() => setPwModalOpen(true)}
      onLogout={() => void handleLogout()}
      logoutBusy={logoutBusy}
    >
      <div className="space-y-6">
        <AlertBanner
          tone="info"
          title="Part 4 Design System Active"
          message={description}
        />

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Account summary">
          <KpiCard
            title="Authenticated Role"
            value={user.role.toUpperCase()}
            subtitle={ROLE_LABELS[user.role]}
            icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
            tone="navy"
          />
          <KpiCard
            title="User ID"
            value={user.login_id}
            subtitle={user.full_name}
            icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
            tone="success"
          />
          <KpiCard
            title="System Health"
            value="Online"
            subtitle="Open live status & UI check"
            icon={<Activity className="h-5 w-5" aria-hidden="true" />}
            tone="info"
            href="/status"
          />
        </section>
      </div>

      <Modal
        open={pwModalOpen}
        title="Change Password"
        description="Minimum 10 characters with uppercase, lowercase, and at least one digit."
        onClose={() => {
          setPwModalOpen(false);
          setPwError(null);
        }}
        size="sm"
      >
        <form onSubmit={(event) => void handlePasswordChange(event)} className="space-y-4">
          <div>
            <label
              htmlFor="modal_current_password"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Current Password
            </label>
            <PasswordInput
              id="modal_current_password"
              name="current_password"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              disabled={pwBusy}
            />
          </div>
          <div>
            <label
              htmlFor="modal_new_password"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              New Password
            </label>
            <PasswordInput
              id="modal_new_password"
              name="new_password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              minLength={10}
              disabled={pwBusy}
            />
          </div>
          {pwError && <AlertBanner tone="error" message={pwError} />}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setPwModalOpen(false);
                setPwError(null);
              }}
              disabled={pwBusy}
            >
              Cancel
            </Button>
            <Button type="submit" loading={pwBusy}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
