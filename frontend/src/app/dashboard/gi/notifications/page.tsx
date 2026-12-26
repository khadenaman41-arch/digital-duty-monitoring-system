"use client";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { NotificationsActivityWorkspace } from "@/components/notifications/notifications-activity-workspace";

export default function GiNotificationsPage() {
  return (
    <GiPortalShell title="Notifications & Activity Logs" subtitle="Your notifications and personal activity log">
      <NotificationsActivityWorkspace />
    </GiPortalShell>
  );
}
