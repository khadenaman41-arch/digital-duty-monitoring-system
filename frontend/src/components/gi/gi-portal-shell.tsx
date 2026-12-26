"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  ClipboardCheck,
  CloudOff,
  FileText,
  LayoutDashboard,
  Map as MapIcon,
  Users,
} from "lucide-react";
import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { PasswordInput } from "@/components/password-input";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { changeOwnPassword, fetchCurrentUser, logoutSession } from "@/lib/api";
import type { UserPublic } from "@/types/api";

const GI_NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard/gi", icon: <LayoutDashboard className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Assigned Employees", href: "/dashboard/gi/employees", icon: <Users className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Attendance", href: "/dashboard/gi/attendance", icon: <ClipboardCheck className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Offline Sync", href: "/dashboard/gi/offline", icon: <CloudOff className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Emergency Alerts", href: "/dashboard/gi/alerts", icon: <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Reports", href: "/dashboard/gi/reports", icon: <FileText className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Point Map", href: "/dashboard/gi/map", icon: <MapIcon className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Transfer History", href: "/dashboard/gi/transfers", icon: <ArrowLeftRight className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Notifications & Logs", href: "/dashboard/gi/notifications", icon: <Bell className="h-4.5 w-4.5" aria-hidden="true" /> },
];

export function GiPortalShell({
  title,
  subtitle = "Ground Inspector Workspace (Point-Isolated)",
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [user, setUser] = useState<UserPublic | null>(null);
  const [ready, setReady] = useState(false);

  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchCurrentUser(controller.signal)
      .then((me) => {
        if (me.role !== "gi") {
          router.replace(me.dashboard_path);
          return;
        }
        setUser(me);
        try { localStorage.setItem("nexora_gi_uid", String(me.id)); } catch {}
        setReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) router.replace("/login");
      });
    return () => controller.abort();
  }, [router]);

  async function handleLogout() {
    setLogoutBusy(true);
    try {
      await logoutSession();
      try { localStorage.removeItem("nexora_gi_uid"); } catch {}
      notify({ tone: "info", title: "Signed out" });
      router.replace("/login");
    } finally {
      setLogoutBusy(false);
    }
  }

  async function handlePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPwBusy(true);
    setPwError(null);
    try {
      const res = await changeOwnPassword({ current_password: currentPassword, new_password: newPassword });
      notify({ tone: "success", title: "Password updated", description: res.message });
      setCurrentPassword("");
      setNewPassword("");
      setPwOpen(false);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Could not change password.");
    } finally {
      setPwBusy(false);
    }
  }

  if (!ready || !user) {
    return <div className="min-h-screen bg-[#f4f6f9] p-6"><PageLoader label="Loading GI workspace..." /></div>;
  }

  return (
    <AppShell user={user} title={title} subtitle={subtitle} navItems={GI_NAV_ITEMS} onOpenPassword={() => setPwOpen(true)} onLogout={() => void handleLogout()} logoutBusy={logoutBusy}>
      {children}
      <Modal open={pwOpen} title="Change Password" onClose={() => { setPwOpen(false); setPwError(null); }} size="sm">
        <form onSubmit={(e) => void handlePassword(e)} className="space-y-4">
          <div>
            <label htmlFor="gi_cur_pw" className="mb-1.5 block text-sm font-medium text-slate-700">Current Password</label>
            <PasswordInput id="gi_cur_pw" name="current_password" value={currentPassword} onChange={setCurrentPassword} />
          </div>
          <div>
            <label htmlFor="gi_new_pw" className="mb-1.5 block text-sm font-medium text-slate-700">New Password</label>
            <PasswordInput id="gi_new_pw" name="new_password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" minLength={10} />
          </div>
          {pwError && <AlertBanner tone="error" message={pwError} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPwOpen(false)}>Cancel</Button>
            <Button type="submit" loading={pwBusy}>Update Password</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
