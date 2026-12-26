"use client";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { AlertsWorkspace } from "@/components/alerts/alerts-workspace";

export default function ZiAlertsPage() {
  return (
    <ZiPortalShell title="Emergency Alerts" subtitle="Monitor and update alerts within your assigned zone">
      <AlertsWorkspace />
    </ZiPortalShell>
  );
}
