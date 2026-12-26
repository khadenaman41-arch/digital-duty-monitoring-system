"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CloudOff, Download, RefreshCw, Trash2, UserX, Wifi, WifiOff } from "lucide-react";
import { EmployeeDetailModal, EmployeeNameButton, type SelectedEmployeeRef } from "@/components/employees/employee-detail-modal";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { DataTable, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { fetchCurrentUser } from "@/lib/api";
import { listGiEmployees } from "@/lib/gi-api";
import {
  deleteQueueRecord,
  enqueueOfflineAttendance,
  generateIdempotencyKey,
  getGiEmployeeCache,
  listOfflineQueue,
  saveGiEmployeeCache,
  updateQueueRecord,
  type OfflineQueueRecord,
  type OfflineSyncState,
} from "@/lib/offline-db";

interface SyncItemResult {
  idempotency_key: string;
  outcome: OfflineSyncState;
  face_verified: boolean;
  message: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function stateBadgeTone(state: OfflineSyncState): "warning" | "success" | "info" | "danger" | "neutral" {
  if (state === "synced") return "success";
  if (state === "pending") return "warning";
  if (state === "duplicate_ignored") return "info";
  if (state === "conflict" || state === "rejected" || state === "unauthorized") return "danger";
  return "neutral";
}

export function GiOfflineWorkspace() {
  const { notify } = useToast();
  const { branding } = useAppPreferences();
  const [userId, setUserId] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<OfflineQueueRecord[]>([]);
  const [employees, setEmployees] = useState<
    Array<{ id: number; employee_id: string; full_name: string; face_registration_status: string }>
  >([]);
  const [cacheDate, setCacheDate] = useState<string | null>(null);
  const [serverSyncedTotal, setServerSyncedTotal] = useState<number | null>(null);

  const [selectedEmpPk, setSelectedEmpPk] = useState("");
  const [attDate, setAttDate] = useState(todayIso());
  const [reason, setReason] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<SelectedEmployeeRef | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const refreshQueue = useCallback(async (uid: number) => {
    try {
      const items = await listOfflineQueue(uid);
      setQueue(items);
    } catch {
      // Ignore if IndexedDB blocked
    }
  }, []);

  const refreshServerInfo = useCallback(async (uid: number) => {
    if (!navigator.onLine) return;
    try {
      const [statusRes, empRes] = await Promise.all([
        fetch("/api/v1/offline/status", { credentials: "include", cache: "no-store" }),
        listGiEmployees({ page: 1, page_size: 100 }),
      ]);
      if (statusRes.ok) {
        const s = await statusRes.json();
        setServerSyncedTotal(s.offline_synced_total ?? 0);
      }
      const simplified = empRes.items.map((e) => ({
        id: e.id,
        employee_id: e.employee_id,
        full_name: e.full_name,
        face_registration_status: e.face_registration_status,
      }));
      setEmployees(simplified);
      const nowIso = new Date().toISOString();
      setCacheDate(nowIso);
      await saveGiEmployeeCache({
        owner_user_id: uid,
        employees: simplified,
        cached_at: nowIso,
      });
    } catch {
      // Fall back silently to cached employee list when server is unreachable
    }
  }, []);

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const init = async (uid: number) => {
      if (!active) return;
      setUserId(uid);
      await refreshQueue(uid);
      const cached = await getGiEmployeeCache(uid).catch(() => null);
      if (cached && active) {
        setEmployees(cached.employees);
        setCacheDate(cached.cached_at);
      }
      if (navigator.onLine && active) {
        await refreshServerInfo(uid);
      }
    };
    fetchCurrentUser()
      .then((me) => init(me.id))
      .catch(() => {
        try {
          const raw = localStorage.getItem("nexora_gi_uid");
          if (raw && Number.isInteger(Number(raw))) {
            void init(Number(raw));
          }
        } catch {}
      });
    return () => {
      active = false;
    };
  }, [refreshQueue, refreshServerInfo]);

  const syncPending = useCallback(async () => {
    if (!userId || !navigator.onLine) return;
    const pendingItems = (await listOfflineQueue(userId)).filter((r) => r.sync_state === "pending");
    if (pendingItems.length === 0) return;

    setSyncing(true);
    try {
      const payload = {
        items: pendingItems.map((item) => ({
          idempotency_key: item.idempotency_key,
          employee_pk: item.employee_pk,
          attendance_date: item.attendance_date,
          status: item.status,
          reason: item.reason,
          challenge_direction: item.challenge_direction ?? "any",
          images_base64: item.images_base64,
        })),
      };
      const res = await fetch("/api/v1/offline/sync", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Synchronization failed.");

      const resultsByKey = new Map<string, SyncItemResult>(
        (body.results as SyncItemResult[]).map((r) => [r.idempotency_key, r])
      );
      const nowIso = new Date().toISOString();
      for (const item of pendingItems) {
        const result = resultsByKey.get(item.idempotency_key);
        if (!result) continue;
        await updateQueueRecord({
          ...item,
          sync_state: result.outcome,
          face_verified_server: result.face_verified,
          last_message: result.message,
          synced_at: result.outcome === "synced" ? nowIso : item.synced_at,
          // Drop heavy image frames after server responds
          images_base64: undefined,
        });
      }
      await refreshQueue(userId);
      await refreshServerInfo(userId);
      notify({
        tone: body.rejected > 0 || body.conflicts > 0 ? "info" : "success",
        title: "Offline sync completed",
        description: `Synced: ${body.synced}, Duplicates: ${body.duplicates}, Conflicts: ${body.conflicts}, Rejected: ${body.rejected}.`,
      });
    } catch (error) {
      notify({
        tone: "error",
        title: "Sync failed",
        description: error instanceof Error ? error.message : "Could not reach server.",
      });
    } finally {
      setSyncing(false);
    }
  }, [notify, refreshQueue, refreshServerInfo, userId]);

  // Automatic synchronization when connectivity returns
  useEffect(() => {
    if (online && userId) {
      const hasPending = queue.some((q) => q.sync_state === "pending");
      if (hasPending && !syncing) {
        void syncPending();
      }
    }
  }, [online, queue, syncPending, syncing, userId]);

  async function handleQueueAbsent(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!userId || !selectedEmpPk) return;
    const emp = employees.find((x) => String(x.id) === selectedEmpPk);
    if (!emp) return;

    const record: OfflineQueueRecord = {
      idempotency_key: generateIdempotencyKey(emp.employee_id, attDate),
      owner_user_id: userId,
      employee_pk: emp.id,
      employee_code: emp.employee_id,
      employee_name: emp.full_name,
      attendance_date: attDate,
      status: "absent",
      reason: reason.trim() || "Queued offline absent mark by GI.",
      face_verified_server: false,
      sync_state: "pending",
      last_message: "Waiting for network sync.",
      queued_at: new Date().toISOString(),
    };
    await enqueueOfflineAttendance(record);
    setReason("");
    setSelectedEmpPk("");
    await refreshQueue(userId);
    notify({
      tone: "info",
      title: "Queued in IndexedDB",
      description: `Absent for ${emp.employee_id} (${attDate}) queued safely.${online ? " Syncing now..." : " Will auto-sync when online."}`,
    });
  }

  async function handleRemove(key: string) {
    if (!userId) return;
    await deleteQueueRecord(key);
    await refreshQueue(userId);
  }

  async function handleInstallPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  }

  const pendingCount = useMemo(() => queue.filter((q) => q.sync_state === "pending").length, [queue]);

  const columns: TableColumn<OfflineQueueRecord>[] = [
    {
      key: "emp",
      header: "Employee",
      render: (r) => (
        <div>
          <EmployeeNameButton
            name={r.employee_name}
            onClick={() => setSelectedEmp({ pk: r.employee_pk, code: r.employee_code, name: r.employee_name })}
          />
          <div className="font-mono text-xs text-slate-500">{r.employee_code}</div>
        </div>
      ),
    },
    { key: "date", header: "Date", render: (r) => <span className="font-mono text-xs">{r.attendance_date}</span> },
    {
      key: "status",
      header: "Marked Status",
      render: (r) => <Badge tone={r.status === "absent" ? "danger" : "info"}>{r.status.replace("_", " ").toUpperCase()}</Badge>,
    },
    {
      key: "verify",
      header: "Server Face Check",
      render: (r) => (r.face_verified_server ? <Badge tone="success">Verified</Badge> : <Badge tone="neutral">Not Verified</Badge>),
    },
    {
      key: "sync",
      header: "Sync State",
      render: (r) => <Badge tone={stateBadgeTone(r.sync_state)}>{r.sync_state.replace("_", " ").toUpperCase()}</Badge>,
    },
    {
      key: "msg",
      header: "Details",
      render: (r) => <span className="block max-w-[260px] whitespace-normal text-xs text-slate-600">{r.last_message}</span>,
    },
    {
      key: "act",
      header: "Action",
      render: (r) => (
        <Button size="sm" variant="secondary" onClick={() => void handleRemove(r.idempotency_key)} aria-label="Remove queue item">
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <AlertBanner
        tone={online ? "info" : "warning"}
        message={
          online
            ? "Connected. Queued records sync automatically with duplicate/conflict protection. Present & Half Day records always require real server-side SFace + liveness verification — offline biometric verification is never faked."
            : "Offline mode active. Absent marks are stored in IndexedDB and will auto-sync once connectivity returns."
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Connection</p>
          <p className={`mt-1 flex items-center gap-1.5 text-lg font-bold ${online ? "text-emerald-700" : "text-amber-700"}`}>
            {online ? <Wifi className="h-5 w-5" aria-hidden="true" /> : <WifiOff className="h-5 w-5" aria-hidden="true" />}
            {online ? "Online" : "Offline"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Pending Queue</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{pendingCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Cached Employees</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{employees.length}</p>
          {cacheDate && <p className="mt-0.5 text-[10px] text-slate-400">Cached {new Date(cacheDate).toLocaleDateString("en-IN")}</p>}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Synced on Server</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{serverSyncedTotal ?? "—"}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <CloudOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <span>IndexedDB Queue (scoped strictly to your GI login)</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {installPrompt && (
            <Button variant="secondary" onClick={() => void handleInstallPwa()}>
              <Download className="h-4 w-4" aria-hidden="true" /> Install {branding.project_name} App
            </Button>
          )}
          <Button
            onClick={() => void syncPending()}
            disabled={!online || pendingCount === 0}
            loading={syncing}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Sync Now ({pendingCount})
          </Button>
        </div>
      </div>

      {/* Queue Offline Absent Form */}
      <form
        onSubmit={(e) => void handleQueueAbsent(e)}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-4 sm:items-end"
      >
        <div>
          <label htmlFor="off_emp" className="mb-1 block text-xs font-medium text-slate-700">
            Employee
          </label>
          <select
            id="off_emp"
            required
            value={selectedEmpPk}
            onChange={(e) => setSelectedEmpPk(e.target.value)}
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Select employee...</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employee_id} — {e.full_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="off_date" className="mb-1 block text-xs font-medium text-slate-700">
            Attendance Date
          </label>
          <input
            id="off_date"
            type="date"
            required
            value={attDate}
            onChange={(e) => setAttDate(e.target.value)}
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="off_reason" className="mb-1 block text-xs font-medium text-slate-700">
            Reason (optional)
          </label>
          <input
            id="off_reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Offline absent note..."
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <Button type="submit" variant="danger" disabled={!selectedEmpPk || !userId}>
          <UserX className="h-4 w-4" aria-hidden="true" /> Queue Absent
        </Button>
      </form>

      <DataTable
        columns={columns}
        rows={queue}
        rowKey={(r) => r.idempotency_key}
        emptyMessage="No offline attendance records in your local queue."
      />
      <EmployeeDetailModal target={selectedEmp} onClose={() => setSelectedEmp(null)} />
    </div>
  );
}
