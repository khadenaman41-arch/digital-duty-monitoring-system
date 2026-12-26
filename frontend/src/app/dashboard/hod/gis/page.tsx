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
    setLoginId(gi.login_id || "");
    setPassword("");
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const cleanLogin = loginId.trim();
      const hasPw = password.length > 0;
      if (editing) {
        if (!editing.login_id && Boolean(cleanLogin) !== hasPw) {
          setFormError("Provide both Login User ID and Password to enable login, or leave both blank.");
          setSaving(false);
          return;
        }
        await updateGi(editing.id, {
          full_name: fullName.trim(),
          zi_id: ziId ? Number(ziId) : null,
          contact_number: contact.trim(),
          login_id: cleanLogin && cleanLogin !== (editing.login_id || "") ? cleanLogin : undefined,
          password: hasPw ? password : undefined,
        });
        notify({
          tone: "success",
          title: hasPw
            ? editing.login_id
              ? "GI updated & password reset"
              : "GI login account created"
            : "GI updated",
        });
      } else {
        if (Boolean(cleanLogin) !== hasPw) {
          setFormError("Provide both Login User ID and Password to enable login, or leave both blank.");
          setSaving(false);
          return;
        }
        await createGi({
          gi_code: giCode.trim(),
          full_name: fullName.trim(),
          department_id: Number(deptId),
          zi_id: ziId ? Number(ziId) : null,
          contact_number: contact.trim() || undefined,
          login_id: cleanLogin || undefined,
          password: hasPw ? password : undefined,
        });
        notify({
          tone: "success",
          title: cleanLogin ? "GI & login account created" : "GI created",
        });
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
    <HodPortalShell title="Ground Inspectors (GIs)" subtitle="Create, edit, and manage GI profiles, Login IDs, and passwords">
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
          <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 dark:border-sky-800 dark:bg-sky-950/30">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {!editing
                  ? "GI Login Account (ID & Password)"
                  : editing.login_id
                    ? "Login Account & Password Reset"
                    : "Create GI Login Account (Not linked yet)"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                {!editing || !editing.login_id
                  ? "Fill both Login User ID and Password to let this GI sign in to the GI Portal."
                  : "Update the User ID or enter a new password below to reset GI login access."}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="gi_login_id" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Login User ID
                </label>
                <input
                  id="gi_login_id"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="e.g. gi_point1"
                  autoComplete="off"
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-xs outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
                />
              </div>
              <div>
                <label htmlFor="gi_pw" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {editing?.login_id ? "New Password (optional)" : "Password"}
                </label>
                <PasswordInput
                  id="gi_pw"
                  name="gi_password"
                  value={password}
                  onChange={setPassword}
                  required={!editing?.login_id && Boolean(loginId.trim())}
                  autoComplete="new-password"
                  placeholder="Min 10 chars (A-Z, a-z, 0-9)"
                />
              </div>
            </div>
          </div>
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
