"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, Power } from "lucide-react";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { OfficerDetailModal, OfficerNameButton, type OfficerDetailData } from "@/components/officers/officer-detail-modal";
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
  const [debouncedSearch, setDebouncedSearch] = useState("");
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

  const [credTarget, setCredTarget] = useState<ZiItem | null>(null);
  const [credLoginId, setCredLoginId] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [credError, setCredError] = useState<string | null>(null);
  const [credSaving, setCredSaving] = useState(false);
  const [selectedOfficer, setSelectedOfficer] = useState<OfficerDetailData | null>(null);

  // Debounce search so typing never spams the backend
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Load departments once on mount
  useEffect(() => {
    getHodOverview()
      .then((ov) => {
        setDepts(ov.departments);
        setDeptId((prev) => prev || (ov.departments[0] ? String(ov.departments[0].id) : ""));
      })
      .catch(() => {
        // Table error handler covers connectivity errors
      });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listZis({ search: debouncedSearch, page, page_size: 10 });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } catch (err) {
      notify({ tone: "error", title: "Failed to load ZIs", description: err instanceof Error ? err.message : "" });
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, notify, page]);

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
    setLoginId(zi.login_id || "");
    setPassword("");
    setFormError(null);
    setFormOpen(true);
  }

  function openCredentials(zi: ZiItem) {
    setCredTarget(zi);
    setCredLoginId(zi.login_id || "");
    setCredPassword("");
    setCredError(null);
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
          setFormError("Provide both Login User ID and Password to link a login account.");
          setSaving(false);
          return;
        }
        await updateZi(editing.id, {
          full_name: fullName.trim(),
          zone_name: zoneName.trim(),
          contact_number: contact.trim(),
          login_id: cleanLogin && cleanLogin !== (editing.login_id || "") ? cleanLogin : undefined,
          password: hasPw ? password : undefined,
        });
        notify({
          tone: "success",
          title: hasPw
            ? editing.login_id
              ? "ZI updated & password reset"
              : "ZI login account created"
            : "ZI updated",
        });
      } else {
        if (!cleanLogin || !hasPw) {
          setFormError("Login User ID and Password are required to create a ZI.");
          setSaving(false);
          return;
        }
        await createZi({
          zi_code: ziCode.trim(),
          full_name: fullName.trim(),
          department_id: Number(deptId),
          zone_name: zoneName.trim(),
          contact_number: contact.trim() || undefined,
          login_id: cleanLogin,
          password,
        });
        notify({ tone: "success", title: "ZI & login account created" });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveCredentials(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!credTarget) return;
    const cleanLogin = credLoginId.trim();
    const hasPw = credPassword.length > 0;
    const loginChanged = Boolean(cleanLogin) && cleanLogin !== (credTarget.login_id || "");

    if (!credTarget.login_id && (!cleanLogin || !hasPw)) {
      setCredError("Provide both Login User ID and Password to create a login account.");
      return;
    }
    if (credTarget.login_id && !loginChanged && !hasPw) {
      setCredError("Change the Login User ID or enter a new password to update.");
      return;
    }

    setCredSaving(true);
    setCredError(null);
    try {
      await updateZi(credTarget.id, {
        login_id: loginChanged ? cleanLogin : undefined,
        password: hasPw ? credPassword : undefined,
      });
      notify({
        tone: "success",
        title: `Credentials updated for ${credTarget.zi_code}`,
      });
      setCredTarget(null);
      await load();
    } catch (err) {
      setCredError(err instanceof Error ? err.message : "Could not update credentials.");
    } finally {
      setCredSaving(false);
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
    {
      key: "name",
      header: "Full Name",
      render: (z) => (
        <OfficerNameButton
          name={z.full_name}
          onClick={() =>
            setSelectedOfficer({
              role: "zi",
              code: z.zi_code,
              fullName: z.full_name,
              departmentName: z.department_name,
              zoneName: z.zone_name,
              loginId: z.login_id ?? null,
              contactNumber: z.contact_number,
              isActive: z.is_active,
              assignedPoints: z.assigned_points,
              assignedGis: z.assigned_gis,
            })
          }
        />
      ),
    },
    { key: "dept", header: "Department", render: (z) => z.department_name },
    { key: "zone", header: "Zone", render: (z) => z.zone_name || "—" },
    {
      key: "login",
      header: "Login ID",
      render: (z) =>
        z.login_id ? (
          <span className="font-mono text-xs">{z.login_id}</span>
        ) : (
          <span className="text-xs text-slate-400">Not linked</span>
        ),
    },
    { key: "pts", header: "GIs / Points", render: (z) => `${z.assigned_gis} / ${z.assigned_points}` },
    {
      key: "status",
      header: "Status",
      render: (z) => (
        <Badge tone={z.is_active ? "success" : "warning"}>{z.is_active ? "ACTIVE" : "INACTIVE"}</Badge>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (z) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => openCredentials(z)}>
            <KeyRound className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" /> ID / Password
          </Button>
          <Button variant="secondary" size="sm" onClick={() => openEdit(z)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void toggleActive(z)}>
            <Power className="h-3.5 w-3.5" aria-hidden="true" /> {z.is_active ? "Disable" : "Enable"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <HodPortalShell
      title="Zonal In-charges (ZIs)"
      subtitle="Create ZIs with mandatory Login ID & Password, or update existing credentials anytime"
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search ZI code, name, zone..."
          />
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Create ZI
          </Button>
        </div>
        <DataTable columns={columns} rows={items} rowKey={(z) => z.id} loading={loading} emptyMessage="No ZIs found." />
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </div>

      {/* Create / Edit ZI Modal */}
      <Modal open={formOpen} title={editing ? "Edit ZI" : "Create ZI"} onClose={() => setFormOpen(false)} size="md">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {!editing && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">ZI Code *</label>
                <input
                  required
                  value={ziCode}
                  onChange={(e) => setZiCode(e.target.value)}
                  placeholder="ZI-7"
                  className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Department *</label>
                <select
                  required
                  value={deptId}
                  onChange={(e) => setDeptId(e.target.value)}
                  className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {depts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Full Name *</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Zone Name</label>
              <input
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Contact Number (optional)</label>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 dark:border-sky-800 dark:bg-sky-950/30">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {!editing
                  ? "ZI Login Account (Required)"
                  : editing.login_id
                    ? "Login Account & Password Reset"
                    : "Create ZI Login Account (Not linked yet)"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                {!editing
                  ? "Login User ID and Password are mandatory to create a ZI."
                  : !editing.login_id
                    ? "Fill both Login User ID and Password to let this ZI sign in."
                    : "Update the User ID or enter a new password to reset login access."}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="zi_login_id" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Login User ID {!editing ? "*" : ""}
                </label>
                <input
                  id="zi_login_id"
                  required={!editing}
                  minLength={3}
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="e.g. zi_zone1"
                  autoComplete="off"
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-xs outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
                />
              </div>
              <div>
                <label htmlFor="zi_pw" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {editing?.login_id ? "New Password (optional)" : "Password *"}
                </label>
                <PasswordInput
                  id="zi_pw"
                  name="zi_password"
                  value={password}
                  onChange={setPassword}
                  required={!editing}
                  minLength={editing?.login_id && !password ? undefined : 10}
                  autoComplete="new-password"
                  placeholder="Min 10 chars (A-Z, a-z, 0-9)"
                />
              </div>
            </div>
          </div>

          {formError && <AlertBanner tone="error" message={formError} />}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Save Changes" : "Create ZI"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Quick Change ID / Password Modal */}
      <Modal
        open={Boolean(credTarget)}
        title={`Update Login ID / Password — ${credTarget?.zi_code ?? ""}`}
        description={credTarget ? `${credTarget.full_name} · Changes take effect immediately for ZI portal sign-in.` : ""}
        onClose={() => setCredTarget(null)}
        size="sm"
      >
        <form onSubmit={(e) => void handleSaveCredentials(e)} className="space-y-3.5">
          <div>
            <label htmlFor="zi_cred_id" className="mb-1 block text-xs font-medium text-slate-700">
              Login User ID {!credTarget?.login_id ? "*" : ""}
            </label>
            <input
              id="zi_cred_id"
              required={!credTarget?.login_id}
              minLength={3}
              value={credLoginId}
              onChange={(e) => setCredLoginId(e.target.value)}
              placeholder="e.g. zi_zone1"
              autoComplete="off"
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-xs outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            />
          </div>
          <div>
            <label htmlFor="zi_cred_pw" className="mb-1 block text-xs font-medium text-slate-700">
              {credTarget?.login_id ? "New Password (optional)" : "Password *"}
            </label>
            <PasswordInput
              id="zi_cred_pw"
              name="zi_cred_password"
              value={credPassword}
              onChange={setCredPassword}
              required={!credTarget?.login_id}
              minLength={credTarget?.login_id && !credPassword ? undefined : 10}
              autoComplete="new-password"
              placeholder="Min 10 chars (A-Z, a-z, 0-9)"
            />
          </div>
          {credError && <AlertBanner tone="error" message={credError} />}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setCredTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={credSaving}>
              Update Credentials
            </Button>
          </div>
        </form>
      </Modal>

      <OfficerDetailModal officer={selectedOfficer} onClose={() => setSelectedOfficer(null)} />
    </HodPortalShell>
  );
}
