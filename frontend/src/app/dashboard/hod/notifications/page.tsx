"use client";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { NotificationsActivityWorkspace } from "@/components/notifications/notifications-activity-workspace";

export default function HodNotificationsPage() {
  return (
    <HodPortalShell title="Notifications & Activity Logs" subtitle="Department-wide notifications and immutable system audit trail">
      <NotificationsActivityWorkspace showRoleFilter />
    </HodPortalShell>
  );
}
