"use client";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { TransfersWorkspace } from "@/components/transfers/transfers-workspace";

export default function ZiTransfersPage() {
  return (
    <ZiPortalShell title="Staff Transfers" subtitle="Transfer staff within your assigned zone and view zone history">
      <TransfersWorkspace />
    </ZiPortalShell>
  );
}
