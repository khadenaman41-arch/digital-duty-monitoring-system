"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Compass, Lock, Pencil } from "lucide-react";
import type { MapPointItem, MapViewerRole } from "@/components/map/leaflet-map-canvas";
import { OfficerDetailModal, OfficerNameButton, type OfficerDetailData } from "@/components/officers/officer-detail-modal";
import { DataTable, FilterSelect, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

const DynamicMapCanvas = dynamic(() => import("@/components/map/leaflet-map-canvas"), {
  ssr: false,
  loading: () => <PageLoader label="Loading OpenStreetMap (Indore)..." />,
});

function formatOfficerLabel(loginId?: string | null, code?: string | null, name?: string | null): string {
  const idPart = (loginId || code || "").trim();
  const namePart = (name || "").trim();
  if (!idPart && !namePart) return "Unassigned";
  if (idPart && namePart && idPart.toLowerCase() !== namePart.toLowerCase()) {
    return `${idPart} (${namePart})`;
  }
  return idPart || namePart;
}

export function PointsMapWorkspace({ role = "hod" }: { role?: MapViewerRole }) {
  const { notify } = useToast();
  const [points, setPoints] = useState<MapPointItem[]>([]);
  const [search, setSearch] = useState("");
  const [coordFilter, setCoordFilter] = useState("all");
  const [scopeFilter, setScopeFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<MapPointItem | null>(null);
  const [streetViewPoint, setStreetViewPoint] = useState<MapPointItem | null>(null);
  const [selectedOfficer, setSelectedOfficer] = useState<OfficerDetailData | null>(null);
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
      const res = await fetch(`/api/v1/map/points${qs}`, { credentials: "include", cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load map points.");
      setPoints(body as MapPointItem[]);
    } catch (error) {
      notify({ tone: "error", title: "Map load failed", description: error instanceof Error ? error.message : "" });
    } finally {
      setLoading(false);
    }
  }, [notify, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    return points.filter((p) => {
      if (coordFilter === "configured" && !p.configured) return false;
      if (coordFilter === "unconfigured" && p.configured) return false;
      if (scopeFilter === "assigned" && p.is_assigned_to_me === false) return false;
      if (scopeFilter === "others" && p.is_assigned_to_me !== false) return false;
      return true;
    });
  }, [coordFilter, scopeFilter, points]);

  function openEdit(pt: MapPointItem) {
    setEditing(pt);
    setAddress(pt.address || "");
    setLat(pt.latitude != null ? String(pt.latitude) : "");
    setLng(pt.longitude != null ? String(pt.longitude) : "");
    setErr(null);
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setErr(null);
    try {
      const payload: { address: string; latitude?: number; longitude?: number } = {
        address: address.trim(),
      };
      const hasLat = lat.trim().length > 0;
      const hasLng = lng.trim().length > 0;
      if (hasLat !== hasLng) {
        setErr("Provide both latitude and longitude together.");
        setSaving(false);
        return;
      }
      if (hasLat && hasLng) {
        const parsedLat = Number(lat);
        const parsedLng = Number(lng);
        if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
          setErr("Latitude and longitude must be valid numbers.");
          setSaving(false);
          return;
        }
        payload.latitude = parsedLat;
        payload.longitude = parsedLng;
      }
      const res = await fetch(`/api/v1/map/points/${editing.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Update failed.");
      notify({ tone: "success", title: `Updated ${editing.point_code}` });
      setEditing(null);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not update point.");
    } finally {
      setSaving(false);
    }
  }

  const columns: TableColumn<MapPointItem>[] = [
    {
      key: "code",
      header: "Point ID",
      render: (p) => (
        <div className="flex items-center gap-1.5">
          <Badge tone={role !== "hod" && p.is_assigned_to_me !== false ? "success" : "navy"}>
            {p.point_code}
          </Badge>
        </div>
      ),
    },
    {
      key: "name",
      header: "Point Name",
      render: (p) => (
        <div>
          <p className="font-medium text-slate-900">{p.point_name}</p>
          {p.zone_name && <p className="text-[11px] text-slate-500">{p.zone_name}</p>}
        </div>
      ),
    },
    {
      key: "zi",
      header: "ZI",
      render: (p) => {
        const label = formatOfficerLabel(p.zi_login_id, p.zi_code, p.zi_name);
        if (label === "Unassigned") return <span className="text-sm text-slate-400">Unassigned</span>;
        return (
          <OfficerNameButton
            name={label}
            onClick={() =>
              setSelectedOfficer({
                role: "zi",
                code: p.zi_code || p.zi_login_id || "ZI",
                fullName: p.zi_name || label,
                departmentName: p.department_name,
                zoneName: p.zone_name,
                loginId: p.zi_login_id ?? null,
              })
            }
          />
        );
      },
    },
    {
      key: "gi",
      header: "GI",
      render: (p) => {
        const label = formatOfficerLabel(p.gi_login_id, p.gi_code, p.gi_name);
        if (label === "Unassigned") return <span className="text-sm text-slate-400">Unassigned</span>;
        return (
          <OfficerNameButton
            name={label}
            onClick={() =>
              setSelectedOfficer({
                role: "gi",
                code: p.gi_code || p.gi_login_id || "GI",
                fullName: p.gi_name || label,
                departmentName: p.department_name,
                ziName: p.zi_name,
                loginId: p.gi_login_id ?? null,
                assignedPoints: [p.point_code],
                employeeCount: p.employee_count,
              })
            }
          />
        );
      },
    },
    ...(role !== "hod"
      ? [
          {
            key: "assignment",
            header: "Access",
            render: (p: MapPointItem) =>
              p.is_assigned_to_me !== false ? (
                <Badge tone="success">{role === "zi" ? "Your Zone" : "Your Point"}</Badge>
              ) : (
                <Badge tone="neutral">Other Point</Badge>
              ),
          },
        ]
      : []),
    {
      key: "staff",
      header: "Staff",
      render: (p) => <span className="text-sm font-medium text-slate-700">{p.employee_count ?? 0}</span>,
    },
    {
      key: "coords",
      header: "Coordinates",
      render: (p) =>
        p.configured && p.latitude != null && p.longitude != null ? (
          <span className="font-mono text-xs">{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</span>
        ) : (
          <Badge tone="warning">Not configured</Badge>
        ),
    },
    {
      key: "edit",
      header: "Action",
      render: (p) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {p.configured && p.latitude != null && p.longitude != null && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setStreetViewPoint({ ...p })}
            >
              <Compass className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" /> Street View
            </Button>
          )}
          {p.can_edit !== false ? (
            <Button variant="secondary" size="sm" onClick={() => openEdit(p)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit Coordinates
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
              <Lock className="h-3 w-3" aria-hidden="true" /> View only
            </span>
          )}
        </div>
      ),
    },
  ];

  const configuredCount = points.filter((p) => p.configured).length;
  const assignedCount = points.filter((p) => p.is_assigned_to_me !== false).length;

  return (
    <div className="space-y-5">
      <AlertBanner
        tone="info"
        message={
          role === "hod"
            ? `Showing ${configuredCount} of ${points.length} configured points across the department. Hover over any point marker on the map to see assigned ZI, GI, names, and staff count.`
            : `Showing ${configuredCount} of ${points.length} department points on the map (${assignedCount} allotted to you, highlighted in green). Hover over any marker to see ZI, GI & point details.`
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={search} onChange={setSearch} placeholder="Search point, ZI, GI, or address..." />
        <div className="flex flex-wrap items-center gap-2.5">
          {role !== "hod" && (
            <FilterSelect
              label="Visibility"
              value={scopeFilter}
              onChange={setScopeFilter}
              options={[
                { label: "All Points", value: "all" },
                { label: role === "zi" ? "My Zone Only" : "My Point Only", value: "assigned" },
                { label: "Other Points", value: "others" },
              ]}
            />
          )}
          <FilterSelect
            label="Coordinates"
            value={coordFilter}
            onChange={setCoordFilter}
            options={[
              { label: "All Pins", value: "all" },
              { label: "Configured", value: "configured" },
              { label: "Not Configured", value: "unconfigured" },
            ]}
          />
        </div>
      </div>

      <DynamicMapCanvas
        points={filtered}
        role={role}
        heightClass="h-[460px]"
        externalSelectedPoint={streetViewPoint}
        onClearExternalSelection={() => setStreetViewPoint(null)}
      />

      <DataTable columns={columns} rows={filtered} rowKey={(p) => p.id} loading={loading} emptyMessage="No points found." />

      <Modal open={Boolean(editing)} title={`Edit Point Coordinates — ${editing?.point_code ?? ""}`} description="Enter verified coordinates manually (no coordinates are invented automatically)." onClose={() => setEditing(null)} size="sm">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Address</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Latitude</label>
              <input type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="e.g. 22.7196" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Longitude</label>
              <input type="number" step="any" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="e.g. 75.8577" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          {err && <AlertBanner tone="error" message={err} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <OfficerDetailModal officer={selectedOfficer} onClose={() => setSelectedOfficer(null)} />
    </div>
  );
}
