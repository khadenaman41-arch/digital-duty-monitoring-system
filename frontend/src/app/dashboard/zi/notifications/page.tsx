"use client";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { NotificationsActivityWorkspace } from "@/components/notifications/notifications-activity-workspace";

export default function ZiNotificationsPage() {
  return (
    <ZiPortalShell title="Notifications & Activity Logs" subtitle="Your notifications and activity trail within your zone">
      <NotificationsActivityWorkspace showRoleFilter />
    </ZiPortalShell>
  );
}
