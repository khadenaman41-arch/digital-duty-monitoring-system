"use client";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { TransfersWorkspace } from "@/components/transfers/transfers-workspace";

export default function HodTransfersPage() {
  return (
    <HodPortalShell title="Staff Transfers" subtitle="Transfer employees across points, GIs, ZIs, or departments">
      <TransfersWorkspace />
    </HodPortalShell>
  );
}
