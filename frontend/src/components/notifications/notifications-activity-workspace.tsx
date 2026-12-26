"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, History } from "lucide-react";
import { DataTable, FilterSelect, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  related_entity_type: string | null;
  related_entity_id: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

interface PaginatedNotificationsResponse {
  items: NotificationItem[];
  unread_count: number;
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

interface ActivityLogItem {
  id: number;
  user_id: number | null;
  user_login_id: string | null;
  user_name: string | null;
  user_role: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details_json: Record<string, unknown>;
  created_at: string;
}

interface PaginatedActivityLogsResponse {
  items: ActivityLogItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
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

function categoryTone(cat: string): "danger" | "warning" | "info" | "success" | "navy" | "neutral" {
  if (cat === "emergency_alert") return "danger";
  if (cat === "transfer") return "info";
  if (cat === "attendance") return "warning";
  if (cat === "report") return "success";
  if (cat === "admin") return "navy";
  return "neutral";
}

export function NotificationsActivityWorkspace({
  showRoleFilter = false,
}: {
  showRoleFilter?: boolean;
}) {
  const { notify } = useToast();
  const [tab, setTab] = useState<"notifications" | "logs">("notifications");

  // Notifications state
  const [catFilter, setCatFilter] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [nPage, setNPage] = useState(1);
  const [nData, setNData] = useState<PaginatedNotificationsResponse>({
    items: [],
    unread_count: 0,
    total: 0,
    page: 1,
    page_size: 15,
    total_pages: 1,
  });
  const [nLoading, setNLoading] = useState(true);

  // Activity logs state
  const [lSearch, setLSearch] = useState("");
  const [lRole, setLRole] = useState("");
  const [lPage, setLPage] = useState(1);
  const [lData, setLData] = useState<PaginatedActivityLogsResponse>({
    items: [],
    total: 0,
    page: 1,
    page_size: 20,
    total_pages: 1,
  });
  const [lLoading, setLLoading] = useState(false);

  const loadNotifications = useCallback(async () => {
    setNLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(nPage),
        page_size: "15",
      });
      if (catFilter) params.set("category", catFilter);
      if (unreadOnly) params.set("unread_only", "true");
      const res = await fetch(`/api/v1/notifications?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load notifications.");
      setNData(body as PaginatedNotificationsResponse);
    } catch (error) {
      notify({
        tone: "error",
        title: "Failed to load notifications",
        description: error instanceof Error ? error.message : "",
      });
    } finally {
      setNLoading(false);
    }
  }, [catFilter, nPage, notify, unreadOnly]);

  const loadLogs = useCallback(async () => {
    setLLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(lPage),
        page_size: "20",
      });
      if (lSearch.trim()) params.set("search", lSearch.trim());
      if (lRole) params.set("role_filter", lRole);
      const res = await fetch(`/api/v1/activity-logs?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load activity logs.");
      setLData(body as PaginatedActivityLogsResponse);
    } catch (error) {
      notify({
        tone: "error",
        title: "Failed to load activity logs",
        description: error instanceof Error ? error.message : "",
      });
    } finally {
      setLLoading(false);
    }
  }, [lPage, lRole, lSearch, notify]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    if (tab === "logs") {
      void loadLogs();
    }
  }, [loadLogs, tab]);

  async function markRead(id: number) {
    try {
      const res = await fetch(`/api/v1/notifications/${id}/read`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not mark notification as read.");
      await loadNotifications();
    } catch (error) {
      notify({ tone: "error", title: "Action failed", description: error instanceof Error ? error.message : "" });
    }
  }

  async function markAllRead() {
    try {
      const res = await fetch("/api/v1/notifications/read-all", {
        method: "POST",
        credentials: "include",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not mark all as read.");
      notify({ tone: "success", title: "All caught up", description: `Marked ${body.updated} notification(s) as read.` });
      await loadNotifications();
    } catch (error) {
      notify({ tone: "error", title: "Action failed", description: error instanceof Error ? error.message : "" });
    }
  }

  const notifColumns: TableColumn<NotificationItem>[] = [
    {
      key: "cat",
      header: "Category",
      render: (n) => (
        <Badge tone={categoryTone(n.category)}>{n.category.replaceAll("_", " ").toUpperCase()}</Badge>
      ),
    },
    {
      key: "content",
      header: "Notification",
      render: (n) => (
        <div className="min-w-[220px] max-w-[420px] whitespace-normal">
          <p className={`text-sm ${n.is_read ? "font-medium text-slate-700" : "font-bold text-slate-900"}`}>
            {!n.is_read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-sky-500" aria-hidden="true" />}
            {n.title}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">{n.message}</p>
        </div>
      ),
    },
    {
      key: "time",
      header: "Date & Time",
      render: (n) => <span className="text-xs text-slate-600">{formatDateTime(n.created_at)}</span>,
    },
    {
      key: "state",
      header: "Action",
      render: (n) =>
        n.is_read ? (
          <Badge tone="neutral">Read</Badge>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => void markRead(n.id)}>
            Mark Read
          </Button>
        ),
    },
  ];

  const logColumns: TableColumn<ActivityLogItem>[] = [
    {
      key: "time",
      header: "Date & Time",
      render: (l) => <span className="text-xs text-slate-600">{formatDateTime(l.created_at)}</span>,
    },
    {
      key: "user",
      header: "User",
      render: (l) => (
        <div className="text-xs">
          <div className="font-medium text-slate-900">{l.user_name || "System"}</div>
          <div className="font-mono text-slate-500">{l.user_login_id || "—"}</div>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (l) => <Badge tone="navy">{l.user_role.toUpperCase()}</Badge>,
    },
    {
      key: "action",
      header: "Action",
      render: (l) => <span className="font-mono text-xs font-medium text-slate-800">{l.action}</span>,
    },
    {
      key: "entity",
      header: "Related Record",
      render: (l) => (
        <span className="text-xs text-slate-600">
          {l.entity_type ? `${l.entity_type}${l.entity_id ? ` #${l.entity_id}` : ""}` : "—"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("notifications")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === "notifications"
              ? "bg-[#0f2544] text-white"
              : "bg-white text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          Notifications
          {nData.unread_count > 0 && (
            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {nData.unread_count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab("logs")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === "logs"
              ? "bg-[#0f2544] text-white"
              : "bg-white text-slate-700 hover:bg-slate-100"
          }`}
        >
          <History className="h-4 w-4" aria-hidden="true" />
          Activity Logs
        </button>
      </div>

      {tab === "notifications" ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <FilterSelect
                label="Category"
                value={catFilter}
                onChange={(v) => {
                  setCatFilter(v);
                  setNPage(1);
                }}
                options={[
                  { label: "All Categories", value: "" },
                  { label: "Emergency Alerts", value: "emergency_alert" },
                  { label: "Staff Transfers", value: "transfer" },
                  { label: "Attendance Updates", value: "attendance" },
                  { label: "Reports", value: "report" },
                  { label: "Administrative", value: "admin" },
                  { label: "System", value: "system" },
                ]}
              />
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(e) => {
                    setUnreadOnly(e.target.checked);
                    setNPage(1);
                  }}
                />
                Unread only
              </label>
            </div>
            <Button
              variant="secondary"
              disabled={nData.unread_count === 0}
              onClick={() => void markAllRead()}
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" /> Mark All Read
            </Button>
          </div>

          <DataTable
            columns={notifColumns}
            rows={nData.items}
            rowKey={(n) => n.id}
            loading={nLoading}
            emptyMessage="No notifications found."
          />

          {nData.total > 0 && (
            <Pagination
              page={nData.page}
              totalPages={nData.total_pages}
              totalItems={nData.total}
              onPageChange={setNPage}
            />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <AlertBanner
            tone="info"
            message="Immutable audit trail strictly scoped to your authorization level. Activity logs cannot be edited or deleted."
          />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={lSearch}
              onChange={(v) => {
                setLSearch(v);
                setLPage(1);
              }}
              placeholder="Search action, user, or record..."
            />
            {showRoleFilter && (
              <FilterSelect
                label="Role"
                value={lRole}
                onChange={(v) => {
                  setLRole(v);
                  setLPage(1);
                }}
                options={[
                  { label: "All Roles", value: "" },
                  { label: "HOD", value: "hod" },
                  { label: "ZI", value: "zi" },
                  { label: "GI", value: "gi" },
                  { label: "System", value: "system" },
                ]}
              />
            )}
          </div>

          <DataTable
            columns={logColumns}
            rows={lData.items}
            rowKey={(l) => l.id}
            loading={lLoading}
            emptyMessage="No activity logs found in your authorized scope."
          />

          {lData.total > 0 && (
            <Pagination
              page={lData.page}
              totalPages={lData.total_pages}
              totalItems={lData.total}
              onPageChange={setLPage}
            />
          )}
        </div>
      )}
    </div>
  );
}
