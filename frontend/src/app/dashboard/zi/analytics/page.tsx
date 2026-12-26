"use client";

import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { ChartsDashboard } from "@/components/charts/charts-dashboard";

export default function ZiAnalyticsPage() {
  return (
    <ZiPortalShell title="Zone Charts & GI Performance" subtitle="Zone-isolated Recharts visualizations">
      <ChartsDashboard />
    </ZiPortalShell>
  );
}
