"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, MapPin, UserCog, Users, XCircle } from "lucide-react";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { DashboardMapSection } from "@/components/map/dashboard-map-section";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { KpiCard } from "@/components/ui/kpi-card";
import { getZiOverview, type ZiOverviewResponse } from "@/lib/zi-api";

export default function ZiDashboardPage() {
  const [data, setData] = useState<ZiOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getZiOverview()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load ZI dashboard."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <ZiPortalShell title="ZI Dashboard" subtitle={data ? `${data.department_name} · ${data.zone_name || data.zi_code}` : "Zonal In-charge Workspace"}>
      {loading ? (
        <PageLoader label="Loading your zone summary..." />
      ) : error || !data ? (
        <AlertBanner tone="error" title="Zone Unavailable" message={error || "No data returned."} />
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">{data.zi_name} ({data.zi_code})</h2>
            <p className="mt-1 text-xs text-slate-500">
              {data.department_name} · {data.zone_name || "Assigned Zone"} · Strict data isolation active for {data.target_date}.
            </p>
          </div>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Zone KPI cards">
            <KpiCard title="Total Assigned GIs" value={data.summary.total_assigned_gis} subtitle="Monitor GI performance" icon={<UserCog className="h-5 w-5" aria-hidden="true" />} tone="info" href="/dashboard/zi/gis" />
            <KpiCard title="Total Assigned Points" value={data.summary.total_assigned_points} subtitle="Assigned traffic points" icon={<MapPin className="h-5 w-5" aria-hidden="true" />} tone="navy" href="/dashboard/zi/points" />
            <KpiCard title="Total Employees" value={data.summary.total_employees} subtitle="Profiles & contacts" icon={<Users className="h-5 w-5" aria-hidden="true" />} tone="navy" href="/dashboard/zi/employees" />
            <KpiCard title="Present" value={data.summary.present_today} subtitle="Today's attendance" icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />} tone="success" href="/dashboard/zi/attendance?status=present" />
            <KpiCard title="Absent" value={data.summary.absent_today} subtitle="Today's absent records" icon={<XCircle className="h-5 w-5" aria-hidden="true" />} tone="danger" href="/dashboard/zi/attendance?status=absent" />
            <KpiCard title="Half Day" value={data.summary.half_day_today} subtitle="Today's half-day records" icon={<Clock className="h-5 w-5" aria-hidden="true" />} tone="warning" href="/dashboard/zi/attendance?status=half_day" />
          </section>

          <DashboardMapSection role="zi" />
        </div>
      )}
    </ZiPortalShell>
  );
}
