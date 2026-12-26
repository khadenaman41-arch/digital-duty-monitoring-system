"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ChevronDown,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Pencil,
  ShieldCheck,
  X,
} from "lucide-react";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { OnlineStatusBadge } from "@/components/pwa/online-status-badge";
import { ProjectBrandingModal } from "@/components/settings/project-branding-modal";
import { Badge } from "@/components/ui/primitives";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";
import type { UserPublic, UserRole } from "@/types/api";

export interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

const ROLE_SHORT: Record<UserRole, string> = {
  hod: "HOD",
  zi: "ZI",
  gi: "GI",
};

export function AppShell({
  user,
  title,
  subtitle,
  navItems,
  onOpenPassword,
  onLogout,
  logoutBusy = false,
  children,
}: {
  user: UserPublic;
  title: string;
  subtitle?: string;
  navItems?: NavItem[];
  onOpenPassword: () => void;
  onLogout: () => void;
  logoutBusy?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { branding } = useAppPreferences();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [brandingOpen, setBrandingOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Only include real, working routes (additional items plug in across Parts 5–17).
  const items: NavItem[] = navItems ?? [
    {
      label: "Dashboard",
      href: user.dashboard_path,
      icon: <LayoutDashboard className="h-4.5 w-4.5" aria-hidden="true" />,
    },
    {
      label: "System Status",
      href: "/status",
      icon: <Activity className="h-4.5 w-4.5" aria-hidden="true" />,
    },
  ];

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-white/10 bg-[#0f2544] text-white dark:border-slate-800 dark:bg-[#070d18]">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <Link
          href={user.dashboard_path}
          className="flex min-w-0 items-center gap-3 focus-visible:outline-none"
          onClick={() => setSidebarOpen(false)}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10">
            <ShieldCheck className="h-5 w-5 text-sky-300" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight tracking-wide">{branding.project_name}</p>
            <p className="mt-0.5 truncate text-[11px] text-slate-300">{branding.project_subtitle}</p>
          </div>
        </Link>
        <div className="flex items-center gap-1">
          {user.role === "hod" && (
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                setBrandingOpen(true);
              }}
              aria-label="Edit project name"
              title="Customize project name"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {items.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setSidebarOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
                active
                  ? "bg-white/15 text-white shadow-xs"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              )}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-white/10 p-4">
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            UI Theme
          </p>
          <ThemeToggle variant="onDark" fullWidth />
        </div>
        <InstallAppButton variant="onDark" fullWidth />
        <div className="rounded-lg bg-white/5 px-3 py-2.5">
          <p className="truncate text-xs font-semibold text-white">{user.full_name}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-300">
            {ROLE_SHORT[user.role]} · {user.login_id}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f6f9]">
      {/* Desktop fixed navy-blue sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile / Tablet slide-over drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-64 max-w-[82vw] shadow-2xl">{sidebarContent}</aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 shadow-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">
                {title}
              </h1>
              {subtitle && <p className="hidden truncate text-xs text-slate-500 sm:block">{subtitle}</p>}
            </div>
          </div>

          {/* Status, Theme + User profile menu */}
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <OnlineStatusBadge />
            <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 transition hover:bg-slate-50"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0f2544] text-xs font-semibold text-white">
                {user.full_name.slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden max-w-[140px] truncate font-medium sm:inline">
                {user.full_name}
              </span>
              <Badge tone="navy" className="hidden sm:inline-flex">
                {ROLE_SHORT[user.role]}
              </Badge>
              <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
              >
                <div className="border-b border-slate-100 px-3 py-2">
                  <p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p>
                  <p className="truncate font-mono text-xs text-slate-500">{user.login_id}</p>
                </div>
                {user.role === "hod" && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setBrandingOpen(true);
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    Project Name &amp; Branding
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenPassword();
                  }}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  Change Password
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={logoutBusy}
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-60"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {logoutBusy ? "Signing out..." : "Logout"}
                </button>
              </div>
            )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
      {user.role === "hod" && (
        <ProjectBrandingModal open={brandingOpen} onClose={() => setBrandingOpen(false)} />
      )}
    </div>
  );
}
