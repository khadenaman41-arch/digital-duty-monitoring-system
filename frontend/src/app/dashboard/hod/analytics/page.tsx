"use client";

import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { ChartsDashboard } from "@/components/charts/charts-dashboard";

export default function HodAnalyticsPage() {
  return (
    <HodPortalShell title="Charts & GI Performance" subtitle="Live database visualizations — no AI analytics">
      <ChartsDashboard />
    </HodPortalShell>
  );
}
