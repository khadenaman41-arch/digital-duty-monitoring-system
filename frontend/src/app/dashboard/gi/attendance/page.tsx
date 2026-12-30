"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ClipboardCheck, History } from "lucide-react";
import { EmployeeDetailModal, EmployeeNameButton, type SelectedEmployeeRef } from "@/components/employees/employee-detail-modal";
import { EmployeeDirectory } from "@/components/employees/employee-directory";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { DataTable, FilterSelect, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/primitives";
import { listGiAttendance, type GiAttendanceItem } from "@/lib/gi-api";

function GiAttendanceContent() {
  const params = useSearchParams();
  const initialStatus = params.get("status") || "all";
  const hasStatusParam = ["present", "absent", "half_day"].includes(initialStatus);

  const [tab, setTab] = useState<"actions" | "history">(hasStatusParam ? "history" : "actions");
  const [targetDate, setTargetDate] = useState("");
  const [statusFilter, setStatusFilter] = useState(hasStatusParam ? initialStatus : "all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<GiAttendanceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedEmp, setSelectedEmp] = useState<SelectedEmployeeRef | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listGiAttendance({
        target_date: targetDate || undefined,
        status_filter: statusFilter,
        search,
        page,
        page_size: 15,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, targetDate]);

  useEffect(() => {
    if (tab === "history") {
      void load();
    }
  }, [load, tab]);

  const columns: TableColumn<GiAttendanceItem>[] = [
    { key: "date", header: "Date", render: (a) => a.attendance_date },
    { key: "code", header: "Employee ID", render: (a) => <span className="font-mono text-xs font-semibold">{a.employee_code}</span> },
    {
      key: "name",
      header: "Employee",
      render: (a) => (
        <EmployeeNameButton
          name={a.employee_name}
          onClick={() => setSelectedEmp({ code: a.employee_code, name: a.employee_name })}
        />
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (a) => (
        <Badge tone={a.status === "present" ? "success" : a.status === "absent" ? "danger" : "warning"}>
          {a.status.replace("_", " ").toUpperCase()}
        </Badge>
      ),
    },
    { key: "face", header: "Face Verified", render: (a) => (a.face_verified ? "Yes" : "No") },
  ];

  return (
    <div className="space-y-4">
      {/* Switch between Mark Attendance (Actions) and Attendance History */}
      <div
        role="tablist"
        aria-label="Attendance views"
        className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-sm font-medium dark:border-slate-700 dark:bg-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "actions"}
          onClick={() => setTab("actions")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 transition ${
            tab === "actions"
              ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          }`}
        >
          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
          Mark Attendance &amp; Actions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          onClick={() => setTab("history")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 transition ${
            tab === "history"
              ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          }`}
        >
          <History className="h-4 w-4" aria-hidden="true" />
          Attendance History
        </button>
      </div>

      {tab === "actions" ? (
        <div className="space-y-4">
          <AlertBanner
            tone="info"
            message="Click Mark Attendance for live face-verified Present/Half Day scan (no GPS), Face to register/update face data, View/Edit/Disable, or Absent to mark absent directly. Use Offline Sync when internet is unavailable."
          />
          <EmployeeDirectory role="gi" showMarkAbsent showMarkAttendance />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Search employee..."
            />
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="date"
                value={targetDate}
                onChange={(e) => {
                  setTargetDate(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <FilterSelect
                label="Status"
                value={statusFilter}
                onChange={(v) => {
                  setStatusFilter(v);
                  setPage(1);
                }}
                options={[
                  { label: "All", value: "all" },
                  { label: "Present", value: "present" },
                  { label: "Absent", value: "absent" },
                  { label: "Half Day", value: "half_day" },
                ]}
              />
            </div>
          </div>
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(a) => a.id}
            loading={loading}
            emptyMessage="No attendance records found for your point."
          />
          <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
          <EmployeeDetailModal target={selectedEmp} onClose={() => setSelectedEmp(null)} />
        </div>
      )}
    </div>
  );
}

export default function GiAttendancePage() {
  return (
    <GiPortalShell title="Attendance & Actions" subtitle="Mark live face attendance, manage employee actions, and review history">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading...</p>}>
        <GiAttendanceContent />
      </Suspense>
    </GiPortalShell>
  );
}
