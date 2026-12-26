"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Compass, Crosshair, Layers, LocateFixed, Maximize2 } from "lucide-react";
import { StreetViewPanel, type SelectedMapLocation } from "@/components/map/street-view-panel";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { useToast } from "@/components/ui/toast";

export interface MapPointItem {
  id: number;
  point_code: string;
  point_name: string;
  department_name: string;
  zone_name?: string | null;
  zi_code?: string | null;
  zi_login_id?: string | null;
  zi_name?: string | null;
  gi_code?: string | null;
  gi_login_id?: string | null;
  gi_name?: string | null;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
  configured: boolean;
  is_assigned_to_me?: boolean;
  can_edit?: boolean;
  employee_count?: number;
}

export type MapViewerRole = "hod" | "zi" | "gi";
type BaseLayerStyle = "auto" | "street" | "light" | "dark" | "satellite";

const INDORE_CENTER: [number, number] = [22.7196, 75.8577];

const TILE_LAYERS: Record<Exclude<BaseLayerStyle, "auto">, { url: string; attribution: string; maxZoom: number }> = {
  street: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  },
  light: {
    url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
    maxZoom: 19,
  },
  dark: {
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
    maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    maxZoom: 19,
  },
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatOfficer(
  loginId?: string | null,
  code?: string | null,
  fullName?: string | null,
): string {
  const idPart = (loginId || code || "").trim();
  const namePart = (fullName || "").trim();
  if (!idPart && !namePart) return "Unassigned";
  if (idPart && namePart) {
    if (idPart.toLowerCase() === namePart.toLowerCase()) return namePart;
    return `${idPart} (${namePart})`;
  }
  return idPart || namePart;
}

function buildPointCardHtml(pt: MapPointItem, role: MapViewerRole, includeCoords: boolean): string {
  const isAssigned = pt.is_assigned_to_me !== false;
  let badgeLabel = "Active";
  let badgeBg = "#e0e7ff";
  let badgeColor = "#0f2544";

  if (role === "zi" || role === "gi") {
    if (isAssigned) {
      badgeLabel = role === "zi" ? "Your Zone" : "Your Point";
      badgeBg = "#d1fae5";
      badgeColor = "#065f46";
    } else {
      badgeLabel = "Other Point";
      badgeBg = "#f1f5f9";
      badgeColor = "#475569";
    }
  }

  const ziLabel = formatOfficer(pt.zi_login_id, pt.zi_code, pt.zi_name);
  const giLabel = formatOfficer(pt.gi_login_id, pt.gi_code, pt.gi_name);
  const zoneRow = pt.zone_name
    ? `<div style="display:flex;justify-content:space-between;gap:10px"><span style="color:#64748b">Zone</span><span style="font-weight:600;text-align:right">${escapeHtml(pt.zone_name)}</span></div>`
    : "";
  const empRow =
    typeof pt.employee_count === "number"
      ? `<div style="display:flex;justify-content:space-between;gap:10px"><span style="color:#64748b">Staff</span><span style="font-weight:600">${pt.employee_count}</span></div>`
      : "";
  const coordsRow =
    includeCoords && pt.latitude != null && pt.longitude != null
      ? `<div style="margin-top:6px;padding-top:5px;border-top:1px solid rgba(148,163,184,0.35);font-family:ui-monospace,SFMono-Regular,monospace;font-size:10.5px;color:#64748b">${pt.latitude.toFixed(5)}, ${pt.longitude.toFixed(5)}</div>`
      : "";

  return `
    <div style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:12px;line-height:1.45;min-width:225px;max-width:280px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
        <div style="font-weight:700;font-size:12.5px;white-space:normal">${escapeHtml(pt.point_name)}</div>
        <span style="flex-shrink:0;font-size:10px;font-weight:700;padding:2px 7px;border-radius:9999px;background:${badgeBg};color:${badgeColor}">${escapeHtml(badgeLabel)}</span>
      </div>
      <div style="font-size:11px;color:#64748b;margin-bottom:6px;font-weight:600">Code: ${escapeHtml(pt.point_code)}</div>
      <div style="display:flex;flex-direction:column;gap:3px;font-size:11.5px">
        ${zoneRow}
        <div style="display:flex;justify-content:space-between;gap:10px">
          <span style="color:#64748b">ZI</span>
          <span style="font-weight:600;text-align:right;white-space:normal">${escapeHtml(ziLabel)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:10px">
          <span style="color:#64748b">GI</span>
          <span style="font-weight:600;text-align:right;white-space:normal">${escapeHtml(giLabel)}</span>
        </div>
        ${empRow}
      </div>
      ${
        pt.address
          ? `<div style="margin-top:6px;font-size:11px;color:#64748b;white-space:normal">${escapeHtml(pt.address)}</div>`
          : ""
      }
      ${coordsRow}
      <div style="margin-top:6px;font-size:10.5px;font-weight:600;color:#0284c7">Click marker to open Street View below</div>
    </div>
  `;
}

export default function LeafletMapCanvas({
  points,
  role = "hod",
  heightClass = "h-[440px]",
  externalSelectedPoint = null,
  onClearExternalSelection,
}: {
  points: MapPointItem[];
  role?: MapViewerRole;
  heightClass?: string;
  externalSelectedPoint?: MapPointItem | null;
  onClearExternalSelection?: () => void;
}) {
  const { theme } = useAppPreferences();
  const { notify } = useToast();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const helperLayerRef = useRef<L.LayerGroup | null>(null);
  const streetPanelRef = useRef<HTMLDivElement | null>(null);

  const [layerStyle, setLayerStyle] = useState<BaseLayerStyle>("auto");
  const [inspectMode, setInspectMode] = useState(false);
  const [locating, setLocating] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<SelectedMapLocation | null>(null);
  const inspectModeRef = useRef(false);

  useEffect(() => {
    inspectModeRef.current = inspectMode;
  }, [inspectMode]);

  const effectiveStyle: Exclude<BaseLayerStyle, "auto"> =
    layerStyle === "auto" ? (theme === "dark" ? "dark" : "street") : layerStyle;

  // Respond when a parent table clicks "Street View" for a row
  useEffect(() => {
    if (!externalSelectedPoint || externalSelectedPoint.latitude == null || externalSelectedPoint.longitude == null) {
      return;
    }
    setSelectedLocation({
      id: `point-${externalSelectedPoint.id}`,
      label: externalSelectedPoint.point_name,
      code: externalSelectedPoint.point_code,
      latitude: externalSelectedPoint.latitude,
      longitude: externalSelectedPoint.longitude,
      source: "point",
      point: externalSelectedPoint,
    });
    if (mapRef.current) {
      mapRef.current.flyTo([externalSelectedPoint.latitude, externalSelectedPoint.longitude], 16, {
        duration: 0.6,
      });
    }
    window.setTimeout(() => {
      streetPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 100);
  }, [externalSelectedPoint]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: INDORE_CENTER,
      zoom: 12,
      zoomControl: true,
    });

    layerRef.current = L.layerGroup().addTo(map);
    helperLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on("click", (evt: L.LeafletMouseEvent) => {
      if (!inspectModeRef.current) return;
      const { lat, lng } = evt.latlng;
      if (helperLayerRef.current) {
        helperLayerRef.current.clearLayers();
        L.marker([lat, lng], {
          icon: L.divIcon({
            className: "nexora-pin-icon",
            html: `<div class="nexora-inspect-pin"></div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          }),
        }).addTo(helperLayerRef.current);
      }
      setSelectedLocation({
        id: `custom-${lat.toFixed(5)}-${lng.toFixed(5)}`,
        label: "Pinned Map Location",
        latitude: lat,
        longitude: lng,
        source: "custom",
      });
      window.setTimeout(() => {
        streetPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 100);
    });

    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerRef.current = null;
      helperLayerRef.current = null;
    };
  }, []);

  // Swap tile layer dynamically when theme or map style changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    const cfg = TILE_LAYERS[effectiveStyle];
    tileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
  }, [effectiveStyle]);

  // Render point markers & click -> Street View handler
  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const configured = points.filter((p) => p.latitude != null && p.longitude != null);
    configured.forEach((pt) => {
      const isAssigned = pt.is_assigned_to_me !== false;
      const isSelected = selectedLocation?.id === `point-${pt.id}`;
      const pinVariant =
        role === "hod"
          ? "nexora-pin-hod"
          : isAssigned
            ? "nexora-pin-assigned"
            : "nexora-pin-other";

      const labelText = pt.point_code || `P${pt.id}`;
      const approxWidth = Math.max(38, labelText.length * 8 + 18);

      const icon = L.divIcon({
        className: "nexora-pin-icon",
        html: `<div class="nexora-pin-badge ${pinVariant}${isSelected ? " nexora-pin-selected" : ""}">${escapeHtml(labelText)}</div>`,
        iconSize: [approxWidth, 30],
        iconAnchor: [Math.round(approxWidth / 2), 30],
        tooltipAnchor: [0, -30],
        popupAnchor: [0, -28],
      });

      const marker = L.marker([pt.latitude!, pt.longitude!], {
        icon,
        zIndexOffset: isSelected ? 1000 : role !== "hod" && isAssigned ? 600 : 100,
        title: `${pt.point_code} - ${pt.point_name}`,
      });

      marker.bindTooltip(buildPointCardHtml(pt, role, false), {
        direction: "top",
        offset: [0, -4],
        opacity: 1,
        className: "nexora-map-tooltip",
      });

      marker.bindPopup(buildPointCardHtml(pt, role, true), {
        maxWidth: 300,
      });

      marker.on("click", () => {
        setSelectedLocation({
          id: `point-${pt.id}`,
          label: pt.point_name,
          code: pt.point_code,
          latitude: pt.latitude!,
          longitude: pt.longitude!,
          source: "point",
          point: pt,
        });
        window.setTimeout(() => {
          streetPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 120);
      });

      marker.addTo(group);
    });
  }, [points, role, selectedLocation?.id]);

  // Fit bounds when point dataset changes
  const fitAllPoints = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const configured = points.filter((p) => p.latitude != null && p.longitude != null);
    if (configured.length === 1) {
      map.setView([configured[0].latitude!, configured[0].longitude!], 14);
    } else if (configured.length > 1) {
      const bounds = L.latLngBounds(configured.map((p) => [p.latitude!, p.longitude!]));
      map.fitBounds(bounds.pad(0.22), { maxZoom: 15 });
    } else {
      map.setView(INDORE_CENTER, 12);
    }
  }, [points]);

  useEffect(() => {
    fitAllPoints();
  }, [fitAllPoints]);

  function handleLocateMe() {
    if (!navigator.geolocation) {
      notify({ tone: "error", title: "Geolocation unavailable", description: "Your browser does not support GPS location." });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        if (mapRef.current && helperLayerRef.current) {
          helperLayerRef.current.clearLayers();
          L.marker([latitude, longitude], {
            icon: L.divIcon({
              className: "nexora-pin-icon",
              html: `<div class="nexora-user-dot"></div>`,
              iconSize: [16, 16],
              iconAnchor: [8, 8],
            }),
            title: "Your Current Location",
          }).addTo(helperLayerRef.current);
          mapRef.current.flyTo([latitude, longitude], 16, { duration: 0.7 });
        }
        setSelectedLocation({
          id: `current-${latitude.toFixed(5)}-${longitude.toFixed(5)}`,
          label: "Current GPS Location",
          latitude,
          longitude,
          source: "current",
        });
        notify({ tone: "success", title: "Located you", description: "Street View opened for your current location." });
        window.setTimeout(() => {
          streetPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 120);
      },
      (err) => {
        setLocating(false);
        notify({
          tone: "error",
          title: "Location permission denied",
          description: err.message || "Allow browser location access to view Street View here.",
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function handleCloseStreetView() {
    setSelectedLocation(null);
    onClearExternalSelection?.();
  }

  const showRoleLegend = role === "zi" || role === "gi";
  const assignedCount = points.filter((p) => p.configured && p.is_assigned_to_me !== false).length;
  const otherCount = points.filter((p) => p.configured && p.is_assigned_to_me === false).length;

  return (
    <div className="space-y-3">
      {/* Interactive map toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/70">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Map Layer:
          </span>
          {(
            [
              { id: "auto", label: "Auto" },
              { id: "street", label: "Street" },
              { id: "light", label: "Minimal" },
              { id: "dark", label: "Night" },
              { id: "satellite", label: "Satellite" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLayerStyle(opt.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                layerStyle === opt.id
                  ? "bg-[#0f2544] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setInspectMode((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              inspectMode
                ? "border-sky-500 bg-sky-600 text-white shadow-xs"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            }`}
            title="Click anywhere on the map to open Street View for that spot"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            {inspectMode ? "Click Map for Street View: ON" : "Inspect Any Spot"}
          </button>

          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locating}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Find your current GPS location and open its Street View"
          >
            <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            {locating ? "Locating..." : "My Location"}
          </button>

          <button
            type="button"
            onClick={fitAllPoints}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Reset zoom to fit all configured points"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            Fit All
          </button>
        </div>
      </div>

      {/* Map container */}
      <div
        ref={containerRef}
        className={`${heightClass} w-full rounded-xl border border-slate-200 bg-slate-100 shadow-xs ${
          inspectMode ? "cursor-crosshair" : ""
        }`}
        aria-label="Interactive traffic points map centered on Indore"
      />

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          {showRoleLegend ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 ring-2 ring-emerald-200" aria-hidden="true" />
                {role === "zi" ? `Your Zone Points (${assignedCount})` : `Your Assigned Point (${assignedCount})`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-500" aria-hidden="true" />
                Other Points ({otherCount})
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0f2544] ring-2 ring-sky-200" aria-hidden="true" />
              All Active Department Points ({assignedCount})
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
          <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          Click any marker (or enable Inspect Any Spot) to open Street View
        </span>
      </div>

      {/* Live Street View & Location Details panel */}
      {selectedLocation && (
        <div ref={streetPanelRef}>
          <StreetViewPanel location={selectedLocation} onClose={handleCloseStreetView} />
        </div>
      )}
    </div>
  );
}
