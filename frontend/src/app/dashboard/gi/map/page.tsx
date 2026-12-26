"use client";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { PointsMapWorkspace } from "@/components/map/points-map-workspace";

export default function GiMapPage() {
  return (
    <GiPortalShell title="Assigned Point Map" subtitle="Your allotted point highlighted alongside all department points">
      <PointsMapWorkspace role="gi" />
    </GiPortalShell>
  );
}
