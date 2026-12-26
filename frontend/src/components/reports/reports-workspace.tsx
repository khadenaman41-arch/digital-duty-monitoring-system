"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { EmployeeDetailModal, EmployeeNameButton, type SelectedEmployeeRef } from "@/components/employees/employee-detail-modal";
import { DataTable, FilterSelect, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { KpiCard } from "@/components/ui/kpi-card";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getEmployeeFilters, type DirectoryFilterOptions } from "@/lib/employees-api";

interface ReportRow {
  employee_id: string;
  employee_name: string;
  contact_number: string;
  department: string;
  point_id: string;
  gi_name: string;
  zi_name: string;
  attendance_date: string;
  attendance_status: string;
  attendance_time: string;
}

interface ReportPreview {
  period: string;
  start_date: string;
  end_date: string;
  stats: {
    total_employees: number;
    total_records: number;
    present: number;
    absent: number;
    half_day: number;
    attendance_percentage: number;
  };
  rows: ReportRow[];
}

export function ReportsWorkspace({ role }: { role: "hod" | "zi" | "gi" }) {
  const { notify } = useToast();
  const [filters, setFilters] = useState<DirectoryFilterOptions | null>(null);
  const [period, setPeriod] = useState("monthly");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deptId, setDeptId] = useState("");
  const [ziId, setZiId] = useState("");
  const [giId, setGiId] = useState("");
  const [pointId, setPointId] = useState("");
  const [data, setData] = useState<ReportPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEmp, setSelectedEmp] = useState<SelectedEmployeeRef | null>(null);

  const buildQuery = useCallback(() => {
    const qs = new URLSearchParams({ period });
    if (period === "custom" || period === "daily") qs.set("start_date", startDate);
    if (period === "custom" || period === "weekly" || period === "monthly") qs.set("end_date", endDate);
    if (role === "hod" && deptId) qs.set("department_id", deptId);
    if (role === "hod" && ziId) qs.set("zi_id", ziId);
    if (role !== "gi" && giId) qs.set("gi_id", giId);
    if (pointId) qs.set("point_id", pointId);
    return qs.toString();
  }, [deptId, endDate, giId, period, pointId, role, startDate, ziId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [opts, repRes] = await Promise.all([
        getEmployeeFilters(),
        fetch(`/api/v1/reports/preview?${buildQuery()}`, { credentials: "include", cache: "no-store" }),
      ]);
      setFilters(opts);
      const body = await repRes.json();
      if (!repRes.ok) throw new Error(body?.detail || "Failed to load report.");
      setData(body as ReportPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Report preview failed.");
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  function download(format: "pdf" | "xlsx") {
    const url = `/api/v1/reports/export/${format}?${buildQuery()}`;
    window.open(url, "_blank", "noopener,noreferrer");
    notify({ tone: "success", title: `Downloading ${format.toUpperCase()} report` });
  }

  const columns: TableColumn<ReportRow>[] = [
    { key: "emp", header: "Employee ID", render: (r) => <span className="font-mono text-xs font-semibold text-[#0f2544]">{r.employee_id}</span> },
    {
      key: "name",
      header: "Name",
      render: (r) => (
        <EmployeeNameButton
          name={r.employee_name}
          onClick={() => setSelectedEmp({ code: r.employee_id, name: r.employee_name })}
        />
      ),
    },
    {
      key: "contact",
      header: "Contact No.",
      render: (r) =>
        r.contact_number && r.contact_number !== "—" ? (
          <a href={`tel:${r.contact_number}`} className="font-mono text-xs text-emerald-700 hover:underline">
            {r.contact_number}
          </a>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    { key: "dept", header: "Department", render: (r) => r.department },
    { key: "pt", header: "Point ID", render: (r) => <Badge tone="navy">{r.point_id}</Badge> },
    { key: "gi", header: "GI", render: (r) => r.gi_name },
    { key: "zi", header: "ZI", render: (r) => r.zi_name },
    { key: "date", header: "Date", render: (r) => r.attendance_date },
    { key: "status", header: "Status", render: (r) => <Badge tone={r.attendance_status === "Present" ? "success" : r.attendance_status === "Absent" ? "danger" : "warning"}>{r.attendance_status}</Badge> },
    { key: "time", header: "Time", render: (r) => r.attendance_time },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <FilterSelect
              label="Period"
              value={period}
              onChange={setPeriod}
              options={[
                { label: "Daily", value: "daily" },
                { label: "Weekly", value: "weekly" },
                { label: "Monthly", value: "monthly" },
                { label: "Custom", value: "custom" },
              ]}
            />
            {(period === "daily" || period === "custom") && (
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            )}
            {(period === "weekly" || period === "monthly" || period === "custom") && (
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => download("xlsx")}>
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" /> Download XLSX
            </Button>
            <Button size="sm" onClick={() => download("pdf")}>
              <Download className="h-4 w-4" aria-hidden="true" /> Download PDF
            </Button>
          </div>
        </div>

        {filters && (
          <div className="flex flex-wrap items-center gap-3">
            {role === "hod" && (
              <FilterSelect label="Dept" value={deptId} onChange={setDeptId} options={[{ label: "All", value: "" }, ...filters.departments.map((d) => ({ label: d.label, value: String(d.id) }))]} />
            )}
            {role === "hod" && (
              <FilterSelect label="ZI" value={ziId} onChange={setZiId} options={[{ label: "All", value: "" }, ...filters.zis.map((z) => ({ label: z.label, value: String(z.id) }))]} />
            )}
            {role !== "gi" && (
              <FilterSelect label="GI" value={giId} onChange={setGiId} options={[{ label: "All", value: "" }, ...filters.gis.map((g) => ({ label: g.label, value: String(g.id) }))]} />
            )}
            <FilterSelect label="Point" value={pointId} onChange={setPointId} options={[{ label: "All", value: "" }, ...filters.points.map((p) => ({ label: p.label, value: String(p.id) }))]} />
          </div>
        )}
      </div>

      {error && <AlertBanner tone="error" message={error} />}

      {loading || !data ? (
        <PageLoader label="Generating report preview..." />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard title="Total Employees" value={data.stats.total_employees} icon={<FileText className="h-5 w-5" aria-hidden="true" />} tone="navy" />
            <KpiCard title="Present" value={data.stats.present} icon={<FileText className="h-5 w-5" aria-hidden="true" />} tone="success" />
            <KpiCard title="Absent" value={data.stats.absent} icon={<FileText className="h-5 w-5" aria-hidden="true" />} tone="danger" />
            <KpiCard title="Half Day" value={data.stats.half_day} icon={<FileText className="h-5 w-5" aria-hidden="true" />} tone="warning" />
            <KpiCard title="Attendance %" value={`${data.stats.attendance_percentage}%`} subtitle={`${data.stats.total_records} records`} icon={<FileText className="h-5 w-5" aria-hidden="true" />} tone="info" />
          </section>
          <DataTable columns={columns} rows={data.rows} rowKey={(r) => `${r.employee_id}-${r.attendance_date}`} emptyMessage="No attendance records match this report filter." />
        </>
      )}
      <EmployeeDetailModal target={selectedEmp} onClose={() => setSelectedEmp(null)} />
    </div>
  );
}
