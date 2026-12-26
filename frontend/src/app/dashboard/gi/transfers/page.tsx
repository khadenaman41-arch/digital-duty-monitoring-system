"use client";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { TransfersWorkspace } from "@/components/transfers/transfers-workspace";

export default function GiTransfersPage() {
  return (
    <GiPortalShell title="Staff Transfer History" subtitle="Read-only transfer log for your assigned point">
      <TransfersWorkspace />
    </GiPortalShell>
  );
}
