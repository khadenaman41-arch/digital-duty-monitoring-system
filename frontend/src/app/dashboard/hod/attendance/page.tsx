"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { EmployeeDetailModal, EmployeeNameButton, type SelectedEmployeeRef } from "@/components/employees/employee-detail-modal";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { DataTable, FilterSelect, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/primitives";
import { listAttendanceOverview, type AttendanceSummaryItem } from "@/lib/hod-api";

function AttendanceContent() {
  const params = useSearchParams();
  const initialStatus = params.get("status") || "all";
  const [targetDate, setTargetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusFilter, setStatusFilter] = useState(
    ["present", "absent", "half_day"].includes(initialStatus) ? initialStatus : "all"
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AttendanceSummaryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedEmp, setSelectedEmp] = useState<SelectedEmployeeRef | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAttendanceOverview({
        target_date: targetDate,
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
    void load();
  }, [load]);

  const columns: TableColumn<AttendanceSummaryItem>[] = [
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
    { key: "dept", header: "Department", render: (a) => a.department_name },
    { key: "pt", header: "Point", render: (a) => a.point_code || "—" },
    { key: "gi", header: "Marked By GI", render: (a) => a.gi_name || "—" },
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search employee ID or name..." />
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            Date
            <input
              type="date"
              value={targetDate}
              onChange={(e) => { setTargetDate(e.target.value); setPage(1); }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </label>
          <FilterSelect
            label="Status"
            value={statusFilter}
            onChange={(v) => { setStatusFilter(v); setPage(1); }}
            options={[
              { label: "All", value: "all" },
              { label: "Present", value: "present" },
              { label: "Absent", value: "absent" },
              { label: "Half Day", value: "half_day" },
            ]}
          />
        </div>
      </div>
      <DataTable columns={columns} rows={items} rowKey={(a) => a.id} loading={loading} emptyMessage="No attendance records found for the selected date and filter." />
      <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      <EmployeeDetailModal target={selectedEmp} onClose={() => setSelectedEmp(null)} />
    </div>
  );
}

export default function HodAttendancePage() {
  return (
    <HodPortalShell title="Attendance" subtitle="Department-wide daily attendance records">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading filters...</p>}>
        <AttendanceContent />
      </Suspense>
    </HodPortalShell>
  );
}
