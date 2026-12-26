"use client";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { AlertsWorkspace } from "@/components/alerts/alerts-workspace";

export default function GiAlertsPage() {
  return (
    <GiPortalShell title="Emergency Alerts" subtitle="Raise and monitor alerts for your assigned point">
      <AlertsWorkspace />
    </GiPortalShell>
  );
}
