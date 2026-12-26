"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { MapPin, Maximize2 } from "lucide-react";
import type { MapPointItem, MapViewerRole } from "@/components/map/leaflet-map-canvas";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/primitives";

const DynamicMapCanvas = dynamic(() => import("@/components/map/leaflet-map-canvas"), {
  ssr: false,
  loading: () => <PageLoader label="Loading interactive points map..." />,
});

const ROLE_COPY: Record<MapViewerRole, { heading: string; subtitle: string; href: string }> = {
  hod: {
    heading: "Department Points Map",
    subtitle: "All active traffic points marked on the map. Hover over any marker to see assigned ZI, GI & names.",
    href: "/dashboard/hod/map",
  },
  zi: {
    heading: "Zone & Department Points Map",
    subtitle: "Your allotted zone points are highlighted in green alongside all other points. Hover over any marker for ZI, GI & names.",
    href: "/dashboard/zi/map",
  },
  gi: {
    heading: "Assigned Point & Department Map",
    subtitle: "Your allotted point is highlighted in green alongside all other points. Hover over any marker for ZI, GI & names.",
    href: "/dashboard/gi/map",
  },
};

export function DashboardMapSection({ role }: { role: MapViewerRole }) {
  const [points, setPoints] = useState<MapPointItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/map/points", {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.detail || "Could not load map points.");
        setPoints(body as MapPointItem[]);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load map points.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const copy = ROLE_COPY[role];
  const configuredCount = points.filter((p) => p.configured).length;
  const assignedCount = points.filter((p) => p.is_assigned_to_me !== false).length;

  return (
    <section
      aria-label={copy.heading}
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4.5 w-4.5 text-[#0f2544]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">{copy.heading}</h2>
            {!loading && !error && (
              <>
                <Badge tone="navy">{configuredCount}/{points.length} Mapped</Badge>
                {role !== "hod" && (
                  <Badge tone="success">
                    {assignedCount} {role === "zi" ? "In Your Zone" : "Assigned to You"}
                  </Badge>
                )}
              </>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">{copy.subtitle}</p>
        </div>
        <Link href={copy.href}>
          <Button variant="secondary" size="sm">
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> Open Full Map
          </Button>
        </Link>
      </div>

      {loading ? (
        <PageLoader label="Loading map markers..." />
      ) : error ? (
        <AlertBanner tone="error" title="Map Unavailable" message={error} />
      ) : (
        <DynamicMapCanvas points={points} role={role} heightClass="h-[390px]" />
      )}
    </section>
  );
}
