"use client";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { GiOfflineWorkspace } from "@/components/offline/gi-offline-workspace";

export default function GiOfflinePage() {
  return (
    <GiPortalShell
      title="Offline Queue & Sync"
      subtitle="PWA IndexedDB queue with idempotent sync and strict server-side verification"
    >
      <GiOfflineWorkspace />
    </GiPortalShell>
  );
}
