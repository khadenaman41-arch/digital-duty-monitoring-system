"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, MapPin, Users, XCircle } from "lucide-react";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { DashboardMapSection } from "@/components/map/dashboard-map-section";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { KpiCard } from "@/components/ui/kpi-card";
import { getGiOverview, type GiOverviewResponse } from "@/lib/gi-api";

export default function GiDashboardPage() {
  const [data, setData] = useState<GiOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getGiOverview()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load GI dashboard."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <GiPortalShell title="GI Dashboard" subtitle={data ? `${data.department_name} · Point ${data.summary.assigned_point_code}` : "Ground Inspector Workspace"}>
      {loading ? (
        <PageLoader label="Loading your assigned point..." />
      ) : error || !data ? (
        <AlertBanner tone="error" title="Point Unavailable" message={error || "No data returned."} />
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">{data.gi_name} ({data.gi_code})</h2>
            <p className="mt-1 text-xs text-slate-500">
              {data.department_name} {data.zi_name ? `· ZI: ${data.zi_name}` : ""} · Point-isolated view for {data.target_date}.
            </p>
          </div>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-label="GI KPI cards">
            <KpiCard title="Assigned Point" value={data.summary.assigned_point_code} subtitle={data.summary.assigned_point_name} icon={<MapPin className="h-5 w-5" aria-hidden="true" />} tone="navy" href="/dashboard/gi/employees" />
            <KpiCard title="Total Employees" value={data.summary.total_employees} subtitle="Assigned to your point" icon={<Users className="h-5 w-5" aria-hidden="true" />} tone="info" href="/dashboard/gi/employees" />
            <KpiCard title="Present" value={data.summary.present_today} subtitle="Face verified today" icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />} tone="success" href="/dashboard/gi/attendance?status=present" />
            <KpiCard title="Absent" value={data.summary.absent_today} subtitle="Marked absent today" icon={<XCircle className="h-5 w-5" aria-hidden="true" />} tone="danger" href="/dashboard/gi/attendance?status=absent" />
            <KpiCard title="Half Day" value={data.summary.half_day_today} subtitle="Face verified half day" icon={<Clock className="h-5 w-5" aria-hidden="true" />} tone="warning" href="/dashboard/gi/attendance?status=half_day" />
          </section>

          <DashboardMapSection role="gi" />
        </div>
      )}
    </GiPortalShell>
  );
}
