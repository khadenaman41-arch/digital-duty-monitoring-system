"use client";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { PointsMapWorkspace } from "@/components/map/points-map-workspace";

export default function HodMapPage() {
  return (
    <HodPortalShell title="Interactive Point Map" subtitle="All active department points marked on Indore OpenStreetMap">
      <PointsMapWorkspace role="hod" />
    </HodPortalShell>
  );
}
