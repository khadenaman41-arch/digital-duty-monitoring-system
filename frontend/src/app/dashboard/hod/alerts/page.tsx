"use client";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { AlertsWorkspace } from "@/components/alerts/alerts-workspace";

export default function HodAlertsPage() {
  return (
    <HodPortalShell title="Emergency Alerts" subtitle="Monitor and manage department-wide emergency alerts">
      <AlertsWorkspace />
    </HodPortalShell>
  );
}
