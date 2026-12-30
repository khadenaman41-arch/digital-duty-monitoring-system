"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Pencil, Plus } from "lucide-react";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { OfficerDetailModal, OfficerNameButton, type OfficerDetailData } from "@/components/officers/officer-detail-modal";
import { DataTable, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  createPoint,
  getHodOverview,
  listGis,
  listPoints,
  listZis,
  reassignAllocation,
  updatePoint,
  type DepartmentCard,
  type GiItem,
  type PointItem,
  type ZiItem,
} from "@/lib/hod-api";

export default function HodPointsPage() {
  const { notify } = useToast();
  const [depts, setDepts] = useState<DepartmentCard[]>([]);
  const [zis, setZis] = useState<ZiItem[]>([]);
  const [gis, setGis] = useState<GiItem[]>([]);
  const [items, setItems] = useState<PointItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PointItem | null>(null);
  const [deptId, setDeptId] = useState("");
  const [ptCode, setPtCode] = useState("");
  const [ptName, setPtName] = useState("");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedOfficer, setSelectedOfficer] = useState<OfficerDetailData | null>(null);
  const [saving, setSaving] = useState(false);

  const [allocPoint, setAllocPoint] = useState<PointItem | null>(null);
  const [allocZiId, setAllocZiId] = useState("");
  const [allocGiId, setAllocGiId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, zRes, gRes, pRes] = await Promise.all([
        getHodOverview(),
        listZis({ page: 1, page_size: 100 }),
        listGis({ page: 1, page_size: 100 }),
        listPoints({ search, page, page_size: 15 }),
      ]);
      setDepts(ov.departments);
      setZis(zRes.items);
      setGis(gRes.items);
      setItems(pRes.items);
      setTotal(pRes.total);
      setTotalPages(pRes.total_pages);
      if (!deptId && ov.departments.length > 0) setDeptId(String(ov.departments[0].id));
    } catch (err) {
      notify({ tone: "error", title: "Load failed", description: err instanceof Error ? err.message : "" });
    } finally {
      setLoading(false);
    }
  }, [deptId, notify, page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setPtCode("");
    setPtName("");
    setAddress("");
    setLat("");
    setLng("");
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(pt: PointItem) {
    setEditing(pt);
    setPtName(pt.point_name);
    setAddress(pt.address || "");
    setLat(pt.latitude != null ? String(pt.latitude) : "");
    setLng(pt.longitude != null ? String(pt.longitude) : "");
    setFormError(null);
    setFormOpen(true);
  }

  function openAlloc(pt: PointItem) {
    setAllocPoint(pt);
    setAllocZiId(pt.zi_id ? String(pt.zi_id) : zis[0] ? String(zis[0].id) : "");
    setAllocGiId(pt.gi_id ? String(pt.gi_id) : gis[0] ? String(gis[0].id) : "");
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const latVal = lat.trim() ? Number(lat) : null;
      const lngVal = lng.trim() ? Number(lng) : null;
      if (editing) {
        await updatePoint(editing.id, {
          point_name: ptName.trim(),
          address: address.trim(),
          latitude: latVal,
          longitude: lngVal,
        });
        notify({ tone: "success", title: "Traffic point updated" });
      } else {
        await createPoint({
          department_id: Number(deptId),
          point_code: ptCode.trim(),
          point_name: ptName.trim(),
          address: address.trim(),
          latitude: latVal,
          longitude: lngVal,
        });
        notify({ tone: "success", title: "Traffic point created" });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAllocSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!allocPoint) return;
    setSaving(true);
    try {
      await reassignAllocation({
        point_id: allocPoint.id,
        zi_id: Number(allocZiId),
        gi_id: Number(allocGiId),
      });
      notify({ tone: "success", title: `Allocation updated for ${allocPoint.point_code}` });
      setAllocPoint(null);
      await load();
    } catch (err) {
      notify({ tone: "error", title: "Allocation failed", description: err instanceof Error ? err.message : "" });
    } finally {
      setSaving(false);
    }
  }

  const columns: TableColumn<PointItem>[] = [
    { key: "code", header: "Point ID", render: (p) => <Badge tone="navy">{p.point_code}</Badge> },
    { key: "name", header: "Point Name", render: (p) => <span className="font-medium text-slate-900">{p.point_name}</span> },
    {
      key: "zi",
      header: "Assigned ZI",
      render: (p) => {
        if (!p.zi_name) return "Unassigned";
        const matchZi = zis.find((z) => z.id === p.zi_id);
        if (!matchZi) return p.zi_name;
        return (
          <OfficerNameButton
            name={p.zi_name}
            onClick={() =>
              setSelectedOfficer({
                role: "zi",
                code: matchZi.zi_code,
                fullName: matchZi.full_name,
                departmentName: matchZi.department_name,
                zoneName: matchZi.zone_name,
                loginId: matchZi.login_id ?? null,
                contactNumber: matchZi.contact_number,
                isActive: matchZi.is_active,
                assignedPoints: matchZi.assigned_points,
                assignedGis: matchZi.assigned_gis,
              })
            }
          />
        );
      },
    },
    {
      key: "gi",
      header: "Assigned GI",
      render: (p) => {
        if (!p.gi_name) return "Unassigned";
        const matchGi = gis.find((g) => g.id === p.gi_id);
        if (!matchGi) return p.gi_name;
        return (
          <OfficerNameButton
            name={p.gi_name}
            onClick={() =>
              setSelectedOfficer({
                role: "gi",
                code: matchGi.gi_code,
                fullName: matchGi.full_name,
                departmentName: matchGi.department_name,
                ziName: matchGi.zi_name,
                loginId: matchGi.login_id ?? null,
                contactNumber: matchGi.contact_number,
                isActive: matchGi.is_active,
                assignedPoints: matchGi.assigned_points,
                employeeCount: matchGi.employee_count,
              })
            }
          />
        );
      },
    },
    { key: "coords", header: "Coordinates", render: (p) => p.latitude != null && p.longitude != null ? <span className="font-mono text-xs">{p.latitude.toFixed(4)}, {p.longitude.toFixed(4)}</span> : <span className="text-xs text-slate-400">Not configured</span> },
    { key: "emp", header: "Employees", render: (p) => p.employee_count },
    {
      key: "actions",
      header: "Actions",
      render: (p) => (
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => openEdit(p)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => openAlloc(p)}><ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" /> Allocate</Button>
        </div>
      ),
    },
  ];

  return (
    <HodPortalShell title="Traffic Points & Allocations" subtitle="Manage points, optional map coordinates, and ZI/GI allocations">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search point code, name, address..." />
          <Button onClick={openCreate}><Plus className="h-4 w-4" aria-hidden="true" /> Create Point</Button>
        </div>
        <DataTable columns={columns} rows={items} rowKey={(p) => p.id} loading={loading} emptyMessage="No traffic points found." />
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </div>

      <Modal open={formOpen} title={editing ? `Edit Point ${editing.point_code}` : "Create Traffic Point"} onClose={() => setFormOpen(false)} size="md">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {!editing && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Point Code</label>
                <input required value={ptCode} onChange={(e) => setPtCode(e.target.value)} placeholder="T12" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Department</label>
                <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Point Name</label>
            <input required value={ptName} onChange={(e) => setPtName(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Address (optional)</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Latitude (optional map pin)</label>
              <input type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="e.g. 22.7196" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Longitude (optional map pin)</label>
              <input type="number" step="any" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="e.g. 75.8577" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          {formError && <AlertBanner tone="error" message={formError} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(allocPoint)} title={`Allocate ${allocPoint?.point_code ?? ""}`} description="Assigning a new ZI/GI preserves the previous allocation in history." onClose={() => setAllocPoint(null)} size="sm">
        <form onSubmit={(e) => void handleAllocSave(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Assign ZI</label>
            <select required value={allocZiId} onChange={(e) => setAllocZiId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {zis.filter((z) => !allocPoint || z.department_id === allocPoint.department_id).map((z) => (
                <option key={z.id} value={z.id}>{z.zi_code} · {z.full_name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Assign GI</label>
            <select required value={allocGiId} onChange={(e) => setAllocGiId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {gis.filter((g) => !allocPoint || g.department_id === allocPoint.department_id).map((g) => (
                <option key={g.id} value={g.id}>{g.gi_code} · {g.full_name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAllocPoint(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Allocation</Button>
          </div>
        </form>
      </Modal>

      <OfficerDetailModal officer={selectedOfficer} onClose={() => setSelectedOfficer(null)} />
    </HodPortalShell>
  );
}
