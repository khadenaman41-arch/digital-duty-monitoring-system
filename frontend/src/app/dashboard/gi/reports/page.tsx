"use client";

import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { ReportsWorkspace } from "@/components/reports/reports-workspace";

export default function GiReportsPage() {
  return (
    <GiPortalShell title="Point Attendance Reports" subtitle="Download point-scoped PDF and Excel (XLSX) reports">
      <ReportsWorkspace role="gi" />
    </GiPortalShell>
  );
}
