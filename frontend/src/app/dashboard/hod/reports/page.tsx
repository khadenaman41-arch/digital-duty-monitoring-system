"use client";

import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { ReportsWorkspace } from "@/components/reports/reports-workspace";

export default function HodReportsPage() {
  return (
    <HodPortalShell title="Attendance Reports" subtitle="Download genuine PDF and Excel (XLSX) department reports">
      <ReportsWorkspace role="hod" />
    </HodPortalShell>
  );
}
