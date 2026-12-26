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
  createGi,
  getHodOverview,
  listGis,
  listZis,
  updateGi,
  type DepartmentCard,
  type GiItem,
  type ZiItem,
} from "@/lib/hod-api";

export default function HodGisPage() {
  const { notify } = useToast();
  const [depts, setDepts] = useState<DepartmentCard[]>([]);
  const [zis, setZis] = useState<ZiItem[]>([]);
  const [items, setItems] = useState<GiItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GiItem | null>(null);
  const [giCode, setGiCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [deptId, setDeptId] = useState("");
  const [ziId, setZiId] = useState("");
  const [contact, setContact] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, zRes, gRes] = await Promise.all([
        getHodOverview(),
        listZis({ page: 1, page_size: 100 }),
        listGis({ search, page, page_size: 10 }),
      ]);
      setDepts(ov.departments);
      setZis(zRes.items);
      setItems(gRes.items);
      setTotal(gRes.total);
      setTotalPages(gRes.total_pages);
      if (!deptId && ov.departments.length > 0) setDeptId(String(ov.departments[0].id));
    } catch (err) {
      notify({ tone: "error", title: "Failed to load GIs", description: err instanceof Error ? err.message : "" });
    } finally {
      setLoading(false);
    }
  }, [deptId, notify, page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setGiCode("");
    setFullName("");
    setZiId("");
    setContact("");
    setLoginId("");
    setPassword("");
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(gi: GiItem) {
    setEditing(gi);
    setFullName(gi.full_name);
    setZiId(gi.zi_id ? String(gi.zi_id) : "");
    setContact(gi.contact_number || "");
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await updateGi(editing.id, {
          full_name: fullName.trim(),
          zi_id: ziId ? Number(ziId) : null,
          contact_number: contact.trim(),
        });
        notify({ tone: "success", title: "GI updated" });
      } else {
        await createGi({
          gi_code: giCode.trim(),
          full_name: fullName.trim(),
          department_id: Number(deptId),
          zi_id: ziId ? Number(ziId) : null,
          contact_number: contact.trim() || undefined,
          login_id: loginId.trim() || undefined,
          password: password || undefined,
        });
        notify({ tone: "success", title: "GI created" });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(gi: GiItem) {
    try {
      await updateGi(gi.id, { is_active: !gi.is_active });
      notify({ tone: "success", title: gi.is_active ? "GI deactivated" : "GI activated" });
      await load();
    } catch (err) {
      notify({ tone: "error", title: "Update failed", description: err instanceof Error ? err.message : "" });
    }
  }

  const columns: TableColumn<GiItem>[] = [
    { key: "code", header: "Code", render: (g) => <Badge tone="navy">{g.gi_code}</Badge> },
    { key: "name", header: "Full Name", render: (g) => <span className="font-medium text-slate-900">{g.full_name}</span> },
    { key: "zi", header: "Assigned ZI", render: (g) => g.zi_name || "Unassigned" },
    { key: "pts", header: "Points", render: (g) => g.assigned_points.length ? g.assigned_points.join(", ") : "—" },
    { key: "emp", header: "Employees", render: (g) => g.employee_count },
    { key: "login", header: "Login ID", render: (g) => g.login_id ? <span className="font-mono text-xs">{g.login_id}</span> : <span className="text-xs text-slate-400">Not linked</span> },
    { key: "status", header: "Status", render: (g) => <Badge tone={g.is_active ? "success" : "warning"}>{g.is_active ? "ACTIVE" : "INACTIVE"}</Badge> },
    {
      key: "actions",
      header: "Actions",
      render: (g) => (
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => openEdit(g)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => void toggleActive(g)}><Power className="h-3.5 w-3.5" aria-hidden="true" /> {g.is_active ? "Disable" : "Enable"}</Button>
        </div>
      ),
    },
  ];

  return (
    <HodPortalShell title="Ground Inspectors (GIs)" subtitle="Create, edit, and manage GI profiles and optional login accounts">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search GI code or name..." />
          <Button onClick={openCreate}><Plus className="h-4 w-4" aria-hidden="true" /> Create GI</Button>
        </div>
        <DataTable columns={columns} rows={items} rowKey={(g) => g.id} loading={loading} emptyMessage="No GIs found." />
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </div>

      <Modal open={formOpen} title={editing ? "Edit GI" : "Create GI"} onClose={() => setFormOpen(false)} size="md">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {!editing && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">GI Code</label>
                <input required value={giCode} onChange={(e) => setGiCode(e.target.value)} placeholder="GI-12" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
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
              <label className="mb-1 block text-xs font-medium text-slate-700">Assigned ZI</label>
              <select value={ziId} onChange={(e) => setZiId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="">Unassigned</option>
                {zis.map((z) => <option key={z.id} value={z.id}>{z.zi_code} · {z.full_name}</option>)}
              </select>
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
              <PasswordInput id="gi_pw" name="gi_password" value={password} onChange={setPassword} required={Boolean(loginId)} autoComplete="new-password" placeholder="Min 10 chars (A-Z, a-z, 0-9)" />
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
