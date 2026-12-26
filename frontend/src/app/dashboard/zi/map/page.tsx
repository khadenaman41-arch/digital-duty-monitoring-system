"use client";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { PointsMapWorkspace } from "@/components/map/points-map-workspace";

export default function ZiMapPage() {
  return (
    <ZiPortalShell title="Zone Point Map" subtitle="Your allotted zone points highlighted alongside all department points">
      <PointsMapWorkspace role="zi" />
    </ZiPortalShell>
  );
}
