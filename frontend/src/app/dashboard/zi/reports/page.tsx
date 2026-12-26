"use client";

import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { ReportsWorkspace } from "@/components/reports/reports-workspace";

export default function ZiReportsPage() {
  return (
    <ZiPortalShell title="Zone Attendance Reports" subtitle="Download zone-scoped PDF and Excel (XLSX) reports">
      <ReportsWorkspace role="zi" />
    </ZiPortalShell>
  );
}
