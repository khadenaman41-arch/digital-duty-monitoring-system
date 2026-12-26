"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Eye, Plus, ShieldAlert } from "lucide-react";
import { DataTable, FilterSelect, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

type AlertPriority = "low" | "medium" | "high" | "critical";
type AlertStatus = "open" | "acknowledged" | "in_progress" | "resolved";

interface AlertPointOption {
  point_id: number;
  point_code: string;
  point_name: string;
  department_id: number;
  department_name: string;
}

interface AlertOptionsResponse {
  role: string;
  can_create: boolean;
  can_update_status: boolean;
  points: AlertPointOption[];
}

interface EmergencyAlertItem {
  id: number;
  department_id: number;
  department_name: string;
  point_id: number | null;
  point_code: string | null;
  point_name: string | null;
  title: string;
  description: string;
  priority: AlertPriority;
  status: AlertStatus;
  submitted_by_user_id: number | null;
  submitted_by_name: string;
  submitted_by_role: string | null;
  resolution_note: string | null;
  resolved_by_name: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

interface AlertSummaryCounts {
  total: number;
  open: number;
  active: number;
  high_or_critical_open: number;
  resolved: number;
}

interface PaginatedAlertsResponse {
  items: EmergencyAlertItem[];
  summary: AlertSummaryCounts;
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

function priorityTone(p: AlertPriority): "danger" | "warning" | "info" | "neutral" {
  if (p === "critical" || p === "high") return "danger";
  if (p === "medium") return "warning";
  return "neutral";
}

function statusTone(s: AlertStatus): "danger" | "warning" | "info" | "success" {
  if (s === "resolved") return "success";
  if (s === "in_progress") return "warning";
  if (s === "acknowledged") return "info";
  return "danger";
}

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatStatusLabel(s: AlertStatus): string {
  return s.replaceAll("_", " ").toUpperCase();
}

export function AlertsWorkspace() {
  const { notify } = useToast();
  const [options, setOptions] = useState<AlertOptionsResponse | null>(null);
  const [data, setData] = useState<PaginatedAlertsResponse>({
    items: [],
    summary: { total: 0, open: 0, active: 0, high_or_critical_open: 0, resolved: 0 },
    total: 0,
    page: 1,
    page_size: 15,
    total_pages: 1,
  });
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<AlertPriority>("high");
  const [pointId, setPointId] = useState("");
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Update status modal
  const [editing, setEditing] = useState<EmergencyAlertItem | null>(null);
  const [nextStatus, setNextStatus] = useState<AlertStatus>("acknowledged");
  const [note, setNote] = useState("");
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  // Detail modal
  const [viewing, setViewing] = useState<EmergencyAlertItem | null>(null);

  const loadOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/alerts/options", {
        credentials: "include",
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load alert options.");
      const opts = body as AlertOptionsResponse;
      setOptions(opts);
      if (opts.points.length === 1) {
        setPointId(String(opts.points[0].point_id));
      }
    } catch (error) {
      notify({
        tone: "error",
        title: "Failed to load alert options",
        description: error instanceof Error ? error.message : "",
      });
    }
  }, [notify]);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: "15",
      });
      if (search.trim()) params.set("search", search.trim());
      if (priorityFilter) params.set("priority", priorityFilter);
      if (statusFilter) params.set("status_filter", statusFilter);
      const res = await fetch(`/api/v1/alerts?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load emergency alerts.");
      setData(body as PaginatedAlertsResponse);
    } catch (error) {
      notify({
        tone: "error",
        title: "Failed to load alerts",
        description: error instanceof Error ? error.message : "",
      });
    } finally {
      setLoading(false);
    }
  }, [notify, page, priorityFilter, search, statusFilter]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  function openCreate() {
    setTitle("");
    setDescription("");
    setPriority("high");
    setPointId(options && options.points.length === 1 ? String(options.points[0].point_id) : "");
    setCreateErr(null);
    setCreateOpen(true);
  }

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateErr(null);
    if (title.trim().length < 3) {
      setCreateErr("Alert title must be at least 3 characters.");
      return;
    }
    if (options?.role !== "gi" && !pointId) {
      setCreateErr("Select the traffic point where this emergency occurred.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/v1/alerts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          priority,
          point_id: pointId ? Number(pointId) : null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not raise emergency alert.");
      notify({
        tone: "success",
        title: "Emergency alert raised",
        description: `Alert #${body.id} logged at ${body.point_code || "assigned point"}.`,
      });
      setCreateOpen(false);
      setPage(1);
      await loadAlerts();
    } catch (error) {
      setCreateErr(error instanceof Error ? error.message : "Could not raise alert.");
    } finally {
      setCreating(false);
    }
  }

  function openStatusUpdate(alert: EmergencyAlertItem) {
    setEditing(alert);
    setNextStatus(
      alert.status === "open"
        ? "acknowledged"
        : alert.status === "acknowledged"
          ? "in_progress"
          : alert.status === "in_progress"
            ? "resolved"
            : "resolved"
    );
    setNote(alert.resolution_note || "");
    setStatusErr(null);
  }

  async function handleStatusUpdate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    setUpdating(true);
    setStatusErr(null);
    try {
      const res = await fetch(`/api/v1/alerts/${editing.id}/status`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          resolution_note: note.trim() || null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Status update failed.");
      notify({
        tone: "success",
        title: `Alert #${editing.id} updated`,
        description: `Status set to ${formatStatusLabel(nextStatus)}.`,
      });
      setEditing(null);
      await loadAlerts();
    } catch (error) {
      setStatusErr(error instanceof Error ? error.message : "Could not update status.");
    } finally {
      setUpdating(false);
    }
  }

  const canUpdateStatus = Boolean(options?.can_update_status);

  const columns: TableColumn<EmergencyAlertItem>[] = [
    {
      key: "point",
      header: "Point",
      render: (a) => <Badge tone="navy">{a.point_code || "—"}</Badge>,
    },
    {
      key: "title",
      header: "Alert",
      render: (a) => (
        <div className="min-w-[200px] max-w-[300px] whitespace-normal">
          <p className="font-semibold text-slate-900">{a.title}</p>
          <p className="line-clamp-2 text-xs text-slate-500">{a.description || "No description provided."}</p>
        </div>
      ),
    },
    {
      key: "priority",
      header: "Priority",
      render: (a) => <Badge tone={priorityTone(a.priority)}>{a.priority.toUpperCase()}</Badge>,
    },
    {
      key: "submitted",
      header: "Submitted By",
      render: (a) => (
        <div className="text-xs">
          <div className="font-medium text-slate-800">{a.submitted_by_name}</div>
          {a.submitted_by_role && (
            <div className="uppercase text-slate-400">{a.submitted_by_role}</div>
          )}
        </div>
      ),
    },
    {
      key: "datetime",
      header: "Date & Time",
      render: (a) => <span className="text-xs text-slate-600">{formatDateTime(a.created_at)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (a) => <Badge tone={statusTone(a.status)}>{formatStatusLabel(a.status)}</Badge>,
    },
    {
      key: "actions",
      header: "Actions",
      render: (a) => (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setViewing(a)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View
          </Button>
          {canUpdateStatus && (
            <Button size="sm" onClick={() => openStatusUpdate(a)}>
              Update
            </Button>
          )}
        </div>
      ),
    },
  ];

  const { summary } = data;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Alerts</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{summary.total}</p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 shadow-xs">
          <p className="text-xs font-medium text-rose-700">Open</p>
          <p className="mt-1 text-2xl font-bold text-rose-900">{summary.open}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs">
          <p className="text-xs font-medium text-amber-700">Ack / In Progress</p>
          <p className="mt-1 text-2xl font-bold text-amber-900">{summary.active}</p>
        </div>
        <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 shadow-xs">
          <p className="flex items-center gap-1 text-xs font-medium text-red-700">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Critical/High Open
          </p>
          <p className="mt-1 text-2xl font-bold text-red-900">{summary.high_or_critical_open}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
          <p className="text-xs font-medium text-emerald-700">Resolved</p>
          <p className="mt-1 text-2xl font-bold text-emerald-900">{summary.resolved}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder="Search title, description, or point..."
          />
          <FilterSelect
            label="Priority"
            value={priorityFilter}
            onChange={(val) => {
              setPriorityFilter(val);
              setPage(1);
            }}
            options={[
              { label: "All", value: "" },
              { label: "Critical", value: "critical" },
              { label: "High", value: "high" },
              { label: "Medium", value: "medium" },
              { label: "Low", value: "low" },
            ]}
          />
          <FilterSelect
            label="Status"
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            options={[
              { label: "All", value: "" },
              { label: "Open", value: "open" },
              { label: "Acknowledged", value: "acknowledged" },
              { label: "In Progress", value: "in_progress" },
              { label: "Resolved", value: "resolved" },
            ]}
          />
        </div>
        <Button variant="danger" onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Raise Alert
        </Button>
      </div>

      <DataTable
        columns={columns}
        rows={data.items}
        rowKey={(a) => a.id}
        loading={loading}
        emptyMessage="No emergency alerts found in your authorized scope."
      />

      {data.total > 0 && (
        <Pagination
          page={data.page}
          totalPages={data.total_pages}
          totalItems={data.total}
          onPageChange={setPage}
        />
      )}

      {/* Raise Alert Modal */}
      <Modal
        open={createOpen}
        title="Raise Emergency Alert"
        description="Immediate alert notification will be dispatched to authorized officers."
        onClose={() => setCreateOpen(false)}
        size="md"
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3.5">
          <div>
            <label htmlFor="alert_title" className="mb-1 block text-xs font-medium text-slate-700">
              Title
            </label>
            <input
              id="alert_title"
              required
              minLength={3}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Major congestion or accident at junction"
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="alert_point" className="mb-1 block text-xs font-medium text-slate-700">
                Point
              </label>
              <select
                id="alert_point"
                value={pointId}
                onChange={(e) => setPointId(e.target.value)}
                disabled={options?.role === "gi" && (options?.points.length ?? 0) <= 1}
                required
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none disabled:bg-slate-100 focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
              >
                {options?.role !== "gi" && <option value="">Select point...</option>}
                {(options?.points ?? []).map((pt) => (
                  <option key={pt.point_id} value={pt.point_id}>
                    {pt.point_code} — {pt.point_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="alert_prio" className="mb-1 block text-xs font-medium text-slate-700">
                Priority
              </label>
              <select
                id="alert_prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as AlertPriority)}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="alert_desc" className="mb-1 block text-xs font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="alert_desc"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide situation details and immediate action needed..."
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            />
          </div>

          {createErr && <AlertBanner tone="error" message={createErr} />}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={creating}>
              <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Dispatch Alert
            </Button>
          </div>
        </form>
      </Modal>

      {/* Update Status Modal */}
      <Modal
        open={Boolean(editing)}
        title={`Update Alert #${editing?.id ?? ""} Status`}
        description={editing ? `${editing.point_code || "—"} — ${editing.title}` : undefined}
        onClose={() => setEditing(null)}
        size="sm"
      >
        <form onSubmit={(e) => void handleStatusUpdate(e)} className="space-y-3.5">
          <div>
            <label htmlFor="next_status" className="mb-1 block text-xs font-medium text-slate-700">
              Status
            </label>
            <select
              id="next_status"
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value as AlertStatus)}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            >
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
          <div>
            <label htmlFor="res_note" className="mb-1 block text-xs font-medium text-slate-700">
              Action / Resolution Note
            </label>
            <textarea
              id="res_note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note explaining action taken..."
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            />
          </div>
          {statusErr && <AlertBanner tone="error" message={statusErr} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={updating}>
              Cancel
            </Button>
            <Button type="submit" loading={updating}>
              Save Status
            </Button>
          </div>
        </form>
      </Modal>

      {/* View Detail Modal */}
      <Modal
        open={Boolean(viewing)}
        title={`Emergency Alert #${viewing?.id ?? ""}`}
        onClose={() => setViewing(null)}
        size="md"
      >
        {viewing && (
          <div className="space-y-3 text-sm text-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="navy">{viewing.point_code || "—"}</Badge>
              <Badge tone={priorityTone(viewing.priority)}>{viewing.priority.toUpperCase()}</Badge>
              <Badge tone={statusTone(viewing.status)}>{formatStatusLabel(viewing.status)}</Badge>
            </div>
            <div>
              <h4 className="font-semibold text-slate-900">{viewing.title}</h4>
              <p className="mt-1 whitespace-pre-wrap text-slate-600">
                {viewing.description || "No description provided."}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2">
              <div>
                <span className="font-medium text-slate-500">Department:</span>{" "}
                <span className="text-slate-900">{viewing.department_name}</span>
              </div>
              <div>
                <span className="font-medium text-slate-500">Point Name:</span>{" "}
                <span className="text-slate-900">{viewing.point_name || "—"}</span>
              </div>
              <div>
                <span className="font-medium text-slate-500">Submitted By:</span>{" "}
                <span className="text-slate-900">
                  {viewing.submitted_by_name}
                  {viewing.submitted_by_role ? ` (${viewing.submitted_by_role.toUpperCase()})` : ""}
                </span>
              </div>
              <div>
                <span className="font-medium text-slate-500">Raised At:</span>{" "}
                <span className="text-slate-900">{formatDateTime(viewing.created_at)}</span>
              </div>
              {viewing.resolved_by_name && (
                <div>
                  <span className="font-medium text-slate-500">Resolved By:</span>{" "}
                  <span className="text-slate-900">{viewing.resolved_by_name}</span>
                </div>
              )}
              {viewing.resolved_at && (
                <div>
                  <span className="font-medium text-slate-500">Resolved At:</span>{" "}
                  <span className="text-slate-900">{formatDateTime(viewing.resolved_at)}</span>
                </div>
              )}
            </div>
            {viewing.resolution_note && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <strong className="block font-semibold">Action / Resolution Note:</strong>
                <span className="mt-0.5 block whitespace-pre-wrap">{viewing.resolution_note}</span>
              </div>
            )}
            <div className="flex justify-end pt-1">
              <Button variant="secondary" onClick={() => setViewing(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
