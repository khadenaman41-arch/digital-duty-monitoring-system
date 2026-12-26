"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Database,
  RefreshCw,
  Server,
  ShieldCheck,
} from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { DataTable, FilterSelect, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { KpiCard } from "@/components/ui/kpi-card";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useToast } from "@/components/ui/toast";
import { fetchApiHealth } from "@/lib/api";
import type { HealthResponse } from "@/types/api";

interface ModuleRow {
  part: string;
  module: string;
  status: "Completed" | "Planned";
  layer: string;
}

const MODULE_ROWS: ModuleRow[] = [
  { part: "Part 1", module: "Project Setup & Environment", status: "Completed", layer: "Full-Stack" },
  { part: "Part 2", module: "Database Architecture (15 Tables)", status: "Completed", layer: "Backend / DB" },
  { part: "Part 3", module: "Authentication & Role-Based Login", status: "Completed", layer: "Full-Stack" },
  { part: "Part 4", module: "Fresh UI/UX Design System", status: "Completed", layer: "Frontend" },
  { part: "Part 5", module: "HOD Dashboard", status: "Planned", layer: "Full-Stack" },
  { part: "Part 6", module: "ZI Dashboard", status: "Planned", layer: "Full-Stack" },
  { part: "Part 7", module: "GI Dashboard", status: "Planned", layer: "Full-Stack" },
  { part: "Part 8", module: "Employee Management & Directory", status: "Planned", layer: "Full-Stack" },
  { part: "Part 9", module: "Face Registration & Embeddings", status: "Planned", layer: "Backend / CV" },
  { part: "Part 10", module: "Face Recognition Attendance", status: "Planned", layer: "Full-Stack" },
  { part: "Part 11", module: "Attendance Reports (PDF / XLSX)", status: "Planned", layer: "Full-Stack" },
  { part: "Part 12", module: "Charts & GI Performance", status: "Planned", layer: "Frontend" },
];

const PAGE_SIZE = 5;

export default function StatusPage() {
  const { notify } = useToast();
  const { branding } = useAppPreferences();
  const [checking, setChecking] = useState(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const checkConnection = useCallback(async (signal?: AbortSignal) => {
    setChecking(true);
    setErrorMessage(null);
    try {
      const data = await fetchApiHealth(signal);
      setHealth(data);
    } catch (error) {
      if (signal?.aborted) return;
      setHealth(null);
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to reach the FastAPI backend."
      );
    } finally {
      if (!signal?.aborted) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkConnection(controller.signal);
    return () => controller.abort();
  }, [checkConnection]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MODULE_ROWS.filter((row) => {
      if (statusFilter !== "all" && row.status.toLowerCase() !== statusFilter) return false;
      if (!q) return true;
      return (
        row.part.toLowerCase().includes(q) ||
        row.module.toLowerCase().includes(q) ||
        row.layer.toLowerCase().includes(q)
      );
    });
  }, [query, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const columns: TableColumn<ModuleRow>[] = [
    {
      key: "part",
      header: "Part",
      render: (row) => <span className="font-mono text-xs font-semibold text-[#0f2544]">{row.part}</span>,
    },
    {
      key: "module",
      header: "Module",
      render: (row) => <span className="font-medium text-slate-900">{row.module}</span>,
    },
    {
      key: "layer",
      header: "Layer",
      render: (row) => <Badge tone="neutral">{row.layer}</Badge>,
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge tone={row.status === "Completed" ? "success" : "info"}>{row.status}</Badge>
      ),
    },
  ];

  const backendOk = Boolean(health);
  const dbOk = Boolean(health?.database.connected);

  return (
    <div className="min-h-screen bg-[#f4f6f9]">
      <header className="bg-[#0f2544] text-white shadow-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10">
              <ShieldCheck className="h-6 w-6 text-sky-300" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-wide">{branding.project_name}</h1>
              <p className="text-xs text-slate-300">
                {branding.tagline}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle variant="onDark" />
            <Link
              href="/login"
              data-keep-light="true"
              className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#0f2544] transition hover:bg-slate-100"
            >
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-slate-900">System Health &amp; UI Status</h2>
            <p className="mt-1 text-sm text-slate-600">
              Live backend connectivity and interactive Part 4 design-system verification.
            </p>
          </div>
          <Button
            loading={checking}
            onClick={() => {
              void checkConnection().then(() => {
                notify({
                  tone: "success",
                  title: "Health refreshed",
                  description: "Checked /api/v1/health response.",
                });
              });
            }}
          >
            {!checking && <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            Re-check connection
          </Button>
        </div>

        {errorMessage && (
          <AlertBanner tone="error" title="Backend Unreachable" message={errorMessage} />
        )}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Service status cards">
          <KpiCard
            title="Frontend"
            value="Running"
            subtitle="Next.js App Router · Tailwind CSS"
            icon={<Activity className="h-5 w-5" aria-hidden="true" />}
            tone="success"
          />
          <KpiCard
            title="Backend API"
            value={checking ? "..." : backendOk ? "Connected" : "Offline"}
            subtitle={health ? `${health.service} v${health.version}` : "/api/v1/health"}
            icon={<Server className="h-5 w-5" aria-hidden="true" />}
            tone={backendOk ? "success" : "danger"}
            onClick={() => setInfoOpen(true)}
          />
          <KpiCard
            title="Database"
            value={checking ? "..." : dbOk ? "Connected" : "Error"}
            subtitle={
              health ? `Dialect: ${health.database.dialect.toUpperCase()} (PG-ready)` : "Waiting..."
            }
            icon={<Database className="h-5 w-5" aria-hidden="true" />}
            tone={dbOk ? "navy" : "danger"}
          />
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Build Progress &amp; Table Controls</h3>
              <p className="text-xs text-slate-500">
                Verify responsive search, filter, pagination, modal, and double-confirmation dialogs.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setInfoOpen(true)}>
                Open Details Modal
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(true)}>
                Test Double Confirm
              </Button>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={query}
              onChange={(val) => {
                setQuery(val);
                setPage(1);
              }}
              placeholder="Search part, module, or layer..."
              ariaLabel="Search build modules"
            />
            <FilterSelect
              label="Status"
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              options={[
                { label: "All", value: "all" },
                { label: "Completed", value: "completed" },
                { label: "Planned", value: "planned" },
              ]}
            />
          </div>

          <div className="mt-4">
            <DataTable
              columns={columns}
              rows={pageRows}
              rowKey={(row) => row.part}
              emptyMessage="No modules match your search filter."
            />
            <Pagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filtered.length}
              onPageChange={setPage}
            />
          </div>
        </section>
      </main>

      <Modal
        open={infoOpen}
        title="Backend Health Response"
        description="Live JSON metadata returned by GET /api/v1/health."
        onClose={() => setInfoOpen(false)}
        size="md"
      >
        {health ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900">{health.status}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
              <dt className="text-xs text-slate-500">Environment</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900">{health.environment}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
              <dt className="text-xs text-slate-500">Database Engine</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900">{health.database.dialect}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
              <dt className="text-xs text-slate-500">Timestamp (UTC)</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900">{health.timestamp}</dd>
            </div>
          </dl>
        ) : (
          <AlertBanner tone="warning" message="No health response loaded yet." />
        )}
        <div className="mt-5 flex justify-end">
          <Button variant="secondary" onClick={() => setInfoOpen(false)}>
            Close
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        title="Double Confirmation Check"
        description="Step 1 of 2: This previews the two-step safety dialog used for sensitive actions like department deletion."
        secondStepPrompt="Step 2 of 2: Click Confirm Test to trigger a success notification (no data is modified)."
        confirmLabel="Confirm Test"
        requireDoubleConfirm
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          notify({
            tone: "success",
            title: "Double confirmation passed",
            description: "Two-step confirmation dialog completed without modifying any data.",
          });
        }}
      />
    </div>
  );
}
