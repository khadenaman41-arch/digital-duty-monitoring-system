"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Map as MapIcon,
  MapPin,
  Shield,
  UserCog,
  Users,
} from "lucide-react";
import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { PasswordInput } from "@/components/password-input";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  ApiError,
  changeOwnPassword,
  fetchCurrentUser,
  logoutSession,
} from "@/lib/api";
import type { UserPublic } from "@/types/api";

const HOD_NAV_ITEMS: NavItem[] = [
  { label: "Overview", href: "/dashboard/hod", icon: <LayoutDashboard className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Departments", href: "/dashboard/hod/departments", icon: <Building2 className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "ZIs", href: "/dashboard/hod/zis", icon: <Shield className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "GIs", href: "/dashboard/hod/gis", icon: <UserCog className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Traffic Points", href: "/dashboard/hod/points", icon: <MapPin className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Employees", href: "/dashboard/hod/employees", icon: <Users className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Attendance", href: "/dashboard/hod/attendance", icon: <ClipboardCheck className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Reports", href: "/dashboard/hod/reports", icon: <FileText className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Charts & GI Perf", href: "/dashboard/hod/analytics", icon: <BarChart3 className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Interactive Map", href: "/dashboard/hod/map", icon: <MapIcon className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Staff Transfers", href: "/dashboard/hod/transfers", icon: <ArrowLeftRight className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Emergency Alerts", href: "/dashboard/hod/alerts", icon: <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "Notifications & Logs", href: "/dashboard/hod/notifications", icon: <Bell className="h-4.5 w-4.5" aria-hidden="true" /> },
  { label: "System Status", href: "/status", icon: <Activity className="h-4.5 w-4.5" aria-hidden="true" /> },
];

export function HodPortalShell({
  title,
  subtitle = "Head of Department Authority Workspace",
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
        if (me.role !== "hod") {
          router.replace(me.dashboard_path);
          return;
        }
        setUser(me);
        setReady(true);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
        } else {
          router.replace("/login");
        }
      });
    return () => controller.abort();
  }, [router]);

  async function handleLogout() {
    setLogoutBusy(true);
    try {
      await logoutSession();
      notify({ tone: "info", title: "Signed out", description: "Your HOD session ended." });
      router.replace("/login");
    } finally {
      setLogoutBusy(false);
    }
  }

  async function handlePassword(event: React.FormEvent<HTMLFormElement>) {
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
      setPwOpen(false);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Could not change password.");
    } finally {
      setPwBusy(false);
    }
  }

  if (!ready || !user) {
    return (
      <div className="min-h-screen bg-[#f4f6f9] p-6">
        <PageLoader label="Loading HOD workspace..." />
      </div>
    );
  }

  return (
    <AppShell
      user={user}
      title={title}
      subtitle={subtitle}
      navItems={HOD_NAV_ITEMS}
      onOpenPassword={() => setPwOpen(true)}
      onLogout={() => void handleLogout()}
      logoutBusy={logoutBusy}
    >
      {children}

      <Modal
        open={pwOpen}
        title="Change Password"
        description="Minimum 10 characters with uppercase, lowercase, and at least one digit."
        onClose={() => {
          setPwOpen(false);
          setPwError(null);
        }}
        size="sm"
      >
        <form onSubmit={(event) => void handlePassword(event)} className="space-y-4">
          <div>
            <label htmlFor="hod_cur_pw" className="mb-1.5 block text-sm font-medium text-slate-700">
              Current Password
            </label>
            <PasswordInput id="hod_cur_pw" name="current_password" value={currentPassword} onChange={setCurrentPassword} />
          </div>
          <div>
            <label htmlFor="hod_new_pw" className="mb-1.5 block text-sm font-medium text-slate-700">
              New Password
            </label>
            <PasswordInput id="hod_new_pw" name="new_password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" minLength={10} />
          </div>
          {pwError && <AlertBanner tone="error" message={pwError} />}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPwOpen(false)} disabled={pwBusy}>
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
