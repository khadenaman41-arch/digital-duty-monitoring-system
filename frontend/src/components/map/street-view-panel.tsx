"use client";

import { useState } from "react";
import {
  Compass,
  Copy,
  ExternalLink,
  Map as MapIcon,
  MapPin,
  Navigation,
  Satellite,
  X,
} from "lucide-react";
import type { MapPointItem } from "@/components/map/leaflet-map-canvas";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

export interface SelectedMapLocation {
  id: string;
  label: string;
  code?: string;
  latitude: number;
  longitude: number;
  source: "point" | "custom" | "current";
  point?: MapPointItem;
}

type PreviewTab = "street" | "satellite" | "map";

function formatOfficer(loginId?: string | null, code?: string | null, fullName?: string | null): string {
  const idPart = (loginId || code || "").trim();
  const namePart = (fullName || "").trim();
  if (!idPart && !namePart) return "Unassigned";
  if (idPart && namePart && idPart.toLowerCase() !== namePart.toLowerCase()) {
    return `${idPart} (${namePart})`;
  }
  return idPart || namePart;
}

export function StreetViewPanel({
  location,
  onClose,
}: {
  location: SelectedMapLocation;
  onClose: () => void;
}) {
  const { notify } = useToast();
  const [tab, setTab] = useState<PreviewTab>("street");

  const lat = location.latitude;
  const lng = location.longitude;
  const coordsText = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

  const embedUrl =
    tab === "street"
      ? `https://maps.google.com/maps?q=&layer=c&cbll=${lat},${lng}&cbp=11,0,0,0,0&output=svembed`
      : tab === "satellite"
        ? `https://maps.google.com/maps?q=${lat},${lng}&t=k&z=18&output=embed`
        : `https://maps.google.com/maps?q=${lat},${lng}&z=16&output=embed`;

  const externalStreetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

  async function handleCopyCoords() {
    try {
      await navigator.clipboard.writeText(coordsText);
      notify({ tone: "success", title: "Coordinates copied", description: coordsText });
    } catch {
      notify({ tone: "info", title: "Coordinates", description: coordsText });
    }
  }

  const pt = location.point;

  return (
    <div
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900"
      aria-label={`Street view for ${location.label}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/80">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {location.label}
            </h3>
            <Badge
              tone={
                location.source === "current"
                  ? "info"
                  : location.source === "custom"
                    ? "warning"
                    : pt?.is_assigned_to_me === false
                      ? "neutral"
                      : "success"
              }
            >
              {location.source === "current"
                ? "Your Location"
                : location.source === "custom"
                  ? "Selected Spot"
                  : location.code || "Point"}
            </Badge>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {coordsText}
            {pt?.address ? ` · ${pt.address}` : ""}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close street view panel"
          className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Mode tabs + external actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-700">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab("street")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === "street"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            Street View
          </button>
          <button
            type="button"
            onClick={() => setTab("satellite")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === "satellite"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <Satellite className="h-3.5 w-3.5" aria-hidden="true" />
            Satellite
          </button>
          <button
            type="button"
            onClick={() => setTab("map")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === "map"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Map
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleCopyCoords()}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Copy Coords
          </Button>
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-xs transition hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            Directions
          </a>
          <a
            href={externalStreetViewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2544] px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-[#1a3a68]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Open Full Street View
          </a>
        </div>
      </div>

      {/* Main content */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className={pt ? "lg:col-span-8" : "lg:col-span-12"}>
          <div className="relative h-[320px] w-full bg-slate-100 dark:bg-slate-950 sm:h-[360px]">
            <iframe
              key={`${tab}-${lat.toFixed(5)}-${lng.toFixed(5)}`}
              title={`${tab === "street" ? "Street View" : tab === "satellite" ? "Satellite View" : "Map View"} for ${location.label}`}
              src={embedUrl}
              className="h-full w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
          <p className="border-t border-slate-100 bg-slate-50/70 px-4 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            Interactive Google {tab === "street" ? "Street View" : tab === "satellite" ? "Satellite" : "Map"} preview. If street imagery is unavailable at this exact spot, switch to <strong>Satellite</strong> or click <strong>Open Full Street View</strong>.
          </p>
        </div>

        {pt && (
          <div className="flex flex-col gap-3 border-t border-slate-200 p-4 lg:col-span-4 lg:border-t-0 lg:border-l dark:border-slate-700">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Point Details
            </div>
            <dl className="space-y-2.5 text-sm">
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Point Code / Name</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">
                  {pt.point_code} — {pt.point_name}
                </dd>
              </div>
              {pt.zone_name && (
                <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Zone</dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100">{pt.zone_name}</dd>
                </div>
              )}
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Zonal In-charge (ZI)</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {formatOfficer(pt.zi_login_id, pt.zi_code, pt.zi_name)}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Ground Inspector (GI)</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {formatOfficer(pt.gi_login_id, pt.gi_code, pt.gi_name)}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Staff Count</dt>
                  <dd className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {pt.employee_count ?? 0}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Department</dt>
                  <dd className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {pt.department_name}
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}
