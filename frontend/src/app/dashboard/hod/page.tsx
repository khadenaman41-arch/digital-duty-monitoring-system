"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  CheckCircle2,
  Clock,
  Database,
  MapPin,
  Shield,
  UserCog,
  Users,
  XCircle,
} from "lucide-react";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { DashboardMapSection } from "@/components/map/dashboard-map-section";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { KpiCard } from "@/components/ui/kpi-card";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getHodOverview, seedTestData, type HodOverviewResponse } from "@/lib/hod-api";

export default function HodDashboardPage() {
  const { branding } = useAppPreferences();
  const { notify } = useToast();
  const [data, setData] = useState<HodOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  async function loadOverview() {
    setLoading(true);
    setError(null);
    try {
      const res = await getHodOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function handleSeedDemo() {
    setSeeding(true);
    try {
      const res = await seedTestData();
      notify({
        tone: "success",
        title: "Test data loaded!",
        description: `Created ${res.counts.zis} ZIs, ${res.counts.gis} GIs, ${res.counts.points} Indore map points, ${res.counts.employees} employees & ${res.counts.attendance} attendance rows.`,
      });
      await loadOverview();
    } catch (err) {
      notify({
        tone: "error",
        title: "Could not load test data",
        description: err instanceof Error ? err.message : "",
      });
    } finally {
      setSeeding(false);
    }
  }

  return (
    <HodPortalShell title="HOD Dashboard" subtitle="Department Overview & Authority Controls">
      {loading ? (
        <PageLoader label="Loading department overview..." />
      ) : error || !data ? (
        <AlertBanner tone="error" title="Overview Unavailable" message={error || "No data returned."} />
      ) : (
        <div className="space-y-8">
          {/* Department Overview MUST be the first section per Master Prompt */}
          <section aria-label="Department Overview">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Department Overview</h2>
                <p className="text-xs text-slate-500">
                  Live organizational summary for {data.target_date}. Click Manage to add, edit, or archive departments.
                </p>
              </div>
              <Link href="/dashboard/hod/departments">
                <Button size="sm">Manage Departments</Button>
              </Link>
            </div>

            {data.departments.length === 0 ? (
              <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50 p-5 sm:flex-row sm:items-center dark:border-sky-800 dark:bg-sky-950/40">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Database is empty — ready for setup or test data
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Load 1 Traffic Department, 6 ZIs, 11 Indore map points (with Street View coords), 11 GIs, 22 employees, 7 days of sample attendance &amp; 2 alerts in one click.
                  </p>
                </div>
                <Button onClick={() => void handleSeedDemo()} loading={seeding} className="shrink-0">
                  <Database className="h-4 w-4" aria-hidden="true" />
                  Load Indore Test Data
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {data.departments.map((dept) => (
                  <Link
                    key={dept.id}
                    href="/dashboard/hod/departments"
                    className="block rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-[#0f2544]/40 hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-900">{dept.name}</h3>
                          <Badge tone="navy">{dept.code}</Badge>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {dept.description || `Operational department managed under ${branding.project_name}.`}
                        </p>
                      </div>
                      <Badge tone={dept.status === "active" ? "success" : "warning"}>
                        {dept.status.toUpperCase()}
                      </Badge>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2.5 text-center sm:grid-cols-4">
                      <MiniStat label="ZIs" value={dept.total_zis} />
                      <MiniStat label="GIs" value={dept.total_gis} />
                      <MiniStat label="Points" value={dept.total_points} />
                      <MiniStat label="Employees" value={dept.total_employees} />
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2.5 text-center">
                      <MiniStat label="Present" value={dept.present_today} tone="text-emerald-700" />
                      <MiniStat label="Absent" value={dept.absent_today} tone="text-red-700" />
                      <MiniStat label="Half Day" value={dept.half_day_today} tone="text-amber-700" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Live Interactive Map directly on HOD Dashboard */}
          <DashboardMapSection role="hod" />

          {/* 8 Clickable KPI Summary Cards */}
          <section aria-label="Organization Summary Cards">
            <h2 className="mb-4 text-lg font-semibold text-slate-900">Quick Access Summary</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                title="Total Departments"
                value={data.summary.total_departments}
                subtitle="Manage departments"
                icon={<Building2 className="h-5 w-5" aria-hidden="true" />}
                tone="navy"
                href="/dashboard/hod/departments"
              />
              <KpiCard
                title="Total ZIs"
                value={data.summary.total_zis}
                subtitle="View & manage ZIs"
                icon={<Shield className="h-5 w-5" aria-hidden="true" />}
                tone="info"
                href="/dashboard/hod/zis"
              />
              <KpiCard
                title="Total GIs"
                value={data.summary.total_gis}
                subtitle="View & manage GIs"
                icon={<UserCog className="h-5 w-5" aria-hidden="true" />}
                tone="info"
                href="/dashboard/hod/gis"
              />
              <KpiCard
                title="Total Points"
                value={data.summary.total_points}
                subtitle="Points & allocations"
                icon={<MapPin className="h-5 w-5" aria-hidden="true" />}
                tone="navy"
                href="/dashboard/hod/points"
              />
              <KpiCard
                title="Total Employees"
                value={data.summary.total_employees}
                subtitle="Employee directory"
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                tone="navy"
                href="/dashboard/hod/employees"
              />
              <KpiCard
                title="Present"
                value={data.summary.present_today}
                subtitle="Today's present records"
                icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
                tone="success"
                href="/dashboard/hod/attendance?status=present"
              />
              <KpiCard
                title="Absent"
                value={data.summary.absent_today}
                subtitle="Today's absent records"
                icon={<XCircle className="h-5 w-5" aria-hidden="true" />}
                tone="danger"
                href="/dashboard/hod/attendance?status=absent"
              />
              <KpiCard
                title="Half Day"
                value={data.summary.half_day_today}
                subtitle="Today's half-day records"
                icon={<Clock className="h-5 w-5" aria-hidden="true" />}
                tone="warning"
                href="/dashboard/hod/attendance?status=half_day"
              />
            </div>
          </section>
        </div>
      )}
    </HodPortalShell>
  );
}

function MiniStat({ label, value, tone = "text-slate-900" }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-2">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className={`text-base font-bold ${tone}`}>{value}</p>
    </div>
  );
}
