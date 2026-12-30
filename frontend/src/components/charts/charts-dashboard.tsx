"use client";

import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { OfficerDetailModal, OfficerNameButton, type OfficerDetailData } from "@/components/officers/officer-detail-modal";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { DataTable, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/primitives";

interface ChartsPayload {
  zi_point_distribution: Array<{ label: string; count: number }>;
  gi_point_allocation: Array<{ label: string; count: number }>;
  status_distribution: Array<{ name: string; value: number }>;
  seven_day_trend: Array<{ date: string; present: number; absent: number; half_day: number }>;
  department_overview: Array<{ department: string; present: number; absent: number; half_day: number }>;
  gi_performance: Array<{
    gi_id: number;
    gi_code: string;
    gi_name: string;
    zi_name: string;
    assigned_points: string;
    employee_count: number;
    marked_today: number;
    marked_last_7_days: number;
    present_7d: number;
    absent_7d: number;
    half_day_7d: number;
    reports_submitted: number;
  }>;
}

const PIE_COLORS = ["#10B981", "#EF4444", "#F59E0B"];

export function ChartsDashboard() {
  const { theme } = useAppPreferences();
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#334155" : "#E2E8F0";
  const axisTick = { fontSize: 12, fill: isDark ? "#94A3B8" : "#475569" };
  const axisTickSm = { fontSize: 11, fill: isDark ? "#94A3B8" : "#475569" };
  const tooltipStyle = {
    backgroundColor: isDark ? "#1E293B" : "#FFFFFF",
    borderColor: isDark ? "#334155" : "#CBD5E1",
    color: isDark ? "#F1F5F9" : "#0F172A",
    borderRadius: "8px",
  };
  const [data, setData] = useState<ChartsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedOfficer, setSelectedOfficer] = useState<OfficerDetailData | null>(null);

  useEffect(() => {
    fetch("/api/v1/charts/dashboard", { credentials: "include", cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.detail || "Failed to load charts.");
        setData(body as ChartsPayload);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Charts load failed."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageLoader label="Loading database charts & GI performance..." />;
  if (error || !data) return <AlertBanner tone="error" message={error || "No chart data available."} />;

  const giCols: TableColumn<ChartsPayload["gi_performance"][number]>[] = [
    { key: "code", header: "GI", render: (g) => <Badge tone="navy">{g.gi_code}</Badge> },
    {
      key: "name",
      header: "Name",
      render: (g) => (
        <OfficerNameButton
          name={g.gi_name}
          onClick={() =>
            setSelectedOfficer({
              role: "gi",
              code: g.gi_code,
              fullName: g.gi_name,
              ziName: g.zi_name,
              assignedPoints: g.assigned_points ? [g.assigned_points] : [],
              employeeCount: g.employee_count,
              present7d: g.present_7d,
              absent7d: g.absent_7d,
              halfDay7d: g.half_day_7d,
              reportsSubmitted: g.reports_submitted,
            })
          }
        />
      ),
    },
    { key: "zi", header: "ZI", render: (g) => g.zi_name },
    { key: "pts", header: "Points", render: (g) => g.assigned_points },
    { key: "emp", header: "Employees", render: (g) => g.employee_count },
    { key: "today", header: "Marked Today", render: (g) => g.marked_today },
    { key: "w7", header: "7d (P / A / HD)", render: (g) => `${g.present_7d} / ${g.absent_7d} / ${g.half_day_7d}` },
    { key: "rep", header: "Reports", render: (g) => g.reports_submitted },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Seven-Day Attendance Trend" subtitle="Daily Present, Absent & Half Day records">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.seven_day_trend}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="date" tick={axisTick} />
              <YAxis allowDecimals={false} tick={axisTick} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend />
              <Line type="monotone" dataKey="present" name="Present" stroke="#10B981" strokeWidth={2} />
              <Line type="monotone" dataKey="absent" name="Absent" stroke="#EF4444" strokeWidth={2} />
              <Line type="monotone" dataKey="half_day" name="Half Day" stroke="#F59E0B" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Present / Absent / Half Day Distribution" subtitle="Last 7 days breakdown">
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={data.status_distribution} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
                {data.status_distribution.map((entry, idx) => (
                  <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="ZI-wise Point Distribution" subtitle="Active allocated points per ZI">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data.zi_point_distribution}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis allowDecimals={false} tick={axisTick} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="count" name="Points" fill={isDark ? "#38BDF8" : "#0F2544"} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="GI-wise Point Allocation" subtitle="Active points assigned per GI">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data.gi_point_allocation}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="label" tick={axisTickSm} />
              <YAxis allowDecimals={false} tick={axisTick} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="count" name="Points" fill="#0284C7" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <ChartCard title="Department Attendance Overview" subtitle="Last 7 days across active departments">
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={data.department_overview}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
            <XAxis dataKey="department" tick={axisTick} />
            <YAxis allowDecimals={false} tick={axisTick} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
            <Bar dataKey="present" name="Present" fill="#10B981" radius={[4, 4, 0, 0]} />
            <Bar dataKey="absent" name="Absent" fill="#EF4444" radius={[4, 4, 0, 0]} />
            <Bar dataKey="half_day" name="Half Day" fill="#F59E0B" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">GI Performance Dashboard</h2>
          <p className="text-xs text-slate-500">
            Attendance marking activity, employee summaries, point assignments, and submitted reports (live DB records).
          </p>
        </div>
        <DataTable columns={giCols} rows={data.gi_performance} rowKey={(g) => g.gi_id} emptyMessage="No active GIs found." />
      </section>

      <OfficerDetailModal officer={selectedOfficer} onClose={() => setSelectedOfficer(null)} />
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mb-4 text-xs text-slate-500">{subtitle}</p>
      {children}
    </section>
  );
}
