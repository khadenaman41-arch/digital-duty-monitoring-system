"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Power } from "lucide-react";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { PasswordInput } from "@/components/password-input";
import { DataTable, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  createZi,
  getHodOverview,
  listZis,
  updateZi,
  type DepartmentCard,
  type ZiItem,
} from "@/lib/hod-api";

export default function HodZisPage() {
  const { notify } = useToast();
  const [depts, setDepts] = useState<DepartmentCard[]>([]);
  const [items, setItems] = useState<ZiItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ZiItem | null>(null);
  const [ziCode, setZiCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [zoneName, setZoneName] = useState("");
  const [contact, setContact] = useState("");
  const [deptId, setDeptId] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, res] = await Promise.all([
        getHodOverview(),
        listZis({ search, page, page_size: 10 }),
      ]);
      setDepts(ov.departments);
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
      if (!deptId && ov.departments.length > 0) setDeptId(String(ov.departments[0].id));
    } catch (err) {
      notify({ tone: "error", title: "Failed to load ZIs", description: err instanceof Error ? err.message : "" });
    } finally {
      setLoading(false);
    }
  }, [deptId, notify, page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setZiCode("");
    setFullName("");
    setZoneName("");
    setContact("");
    setLoginId("");
    setPassword("");
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(zi: ZiItem) {
    setEditing(zi);
    setFullName(zi.full_name);
    setZoneName(zi.zone_name);
    setContact(zi.contact_number || "");
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await updateZi(editing.id, { full_name: fullName.trim(), zone_name: zoneName.trim(), contact_number: contact.trim() });
        notify({ tone: "success", title: "ZI updated" });
      } else {
        await createZi({
          zi_code: ziCode.trim(),
          full_name: fullName.trim(),
          department_id: Number(deptId),
          zone_name: zoneName.trim(),
          contact_number: contact.trim() || undefined,
          login_id: loginId.trim() || undefined,
          password: password || undefined,
        });
        notify({ tone: "success", title: "ZI created" });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(zi: ZiItem) {
    try {
      await updateZi(zi.id, { is_active: !zi.is_active });
      notify({ tone: "success", title: zi.is_active ? "ZI deactivated" : "ZI activated" });
      await load();
    } catch (err) {
      notify({ tone: "error", title: "Update failed", description: err instanceof Error ? err.message : "" });
    }
  }

  const columns: TableColumn<ZiItem>[] = [
    { key: "code", header: "Code", render: (z) => <Badge tone="navy">{z.zi_code}</Badge> },
    { key: "name", header: "Full Name", render: (z) => <span className="font-medium text-slate-900">{z.full_name}</span> },
    { key: "dept", header: "Department", render: (z) => z.department_name },
    { key: "zone", header: "Zone", render: (z) => z.zone_name || "—" },
    { key: "login", header: "Login ID", render: (z) => z.login_id ? <span className="font-mono text-xs">{z.login_id}</span> : <span className="text-xs text-slate-400">Not linked</span> },
    { key: "pts", header: "GIs / Points", render: (z) => `${z.assigned_gis} / ${z.assigned_points}` },
    { key: "status", header: "Status", render: (z) => <Badge tone={z.is_active ? "success" : "warning"}>{z.is_active ? "ACTIVE" : "INACTIVE"}</Badge> },
    {
      key: "actions",
      header: "Actions",
      render: (z) => (
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => openEdit(z)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => void toggleActive(z)}><Power className="h-3.5 w-3.5" aria-hidden="true" /> {z.is_active ? "Disable" : "Enable"}</Button>
        </div>
      ),
    },
  ];

  return (
    <HodPortalShell title="Zonal In-charges (ZIs)" subtitle="Create, edit, and manage ZI profiles and optional login accounts">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search ZI code, name, zone..." />
          <Button onClick={openCreate}><Plus className="h-4 w-4" aria-hidden="true" /> Create ZI</Button>
        </div>
        <DataTable columns={columns} rows={items} rowKey={(z) => z.id} loading={loading} emptyMessage="No ZIs found." />
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </div>

      <Modal open={formOpen} title={editing ? "Edit ZI" : "Create ZI"} onClose={() => setFormOpen(false)} size="md">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {!editing && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">ZI Code</label>
                <input required value={ziCode} onChange={(e) => setZiCode(e.target.value)} placeholder="ZI-7" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Department</label>
                <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                  {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Zone Name</label>
              <input value={zoneName} onChange={(e) => setZoneName(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Contact Number (optional)</label>
            <input value={contact} onChange={(e) => setContact(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          {!editing && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
              <p className="text-xs font-medium text-slate-700">Optional Login Account (fill both to enable login)</p>
              <input value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="Login User ID (optional)" className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
              <PasswordInput id="zi_pw" name="zi_password" value={password} onChange={setPassword} required={Boolean(loginId)} autoComplete="new-password" placeholder="Min 10 chars (A-Z, a-z, 0-9)" />
            </div>
          )}
          {formError && <AlertBanner tone="error" message={formError} />}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>
    </HodPortalShell>
  );
}
