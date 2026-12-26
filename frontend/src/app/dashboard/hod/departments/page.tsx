"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, Pencil, Plus, Power } from "lucide-react";
import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  archiveDepartment,
  createDepartment,
  getDepartmentImpact,
  getHodOverview,
  updateDepartment,
  type DepartmentCard,
  type DepartmentImpact,
} from "@/lib/hod-api";

export default function HodDepartmentsPage() {
  const { notify } = useToast();
  const [depts, setDepts] = useState<DepartmentCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentCard | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [impact, setImpact] = useState<DepartmentImpact | null>(null);
  const [archiving, setArchiving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getHodOverview({ include_archived: showArchived });
      setDepts(res.departments);
    } catch (err) {
      notify({
        tone: "error",
        title: "Load failed",
        description: err instanceof Error ? err.message : "Could not load departments.",
      });
    } finally {
      setLoading(false);
    }
  }, [notify, showArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setCode("");
    setName("");
    setDescription("");
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(dept: DepartmentCard) {
    setEditing(dept);
    setCode(dept.code);
    setName(dept.name);
    setDescription(dept.description);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await updateDepartment(editing.id, { name: name.trim(), description: description.trim() });
        notify({ tone: "success", title: "Department updated" });
      } else {
        await createDepartment({ code: code.trim(), name: name.trim(), description: description.trim() });
        notify({ tone: "success", title: "Department created" });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(dept: DepartmentCard) {
    try {
      await updateDepartment(dept.id, { is_active: !dept.is_active });
      notify({
        tone: "success",
        title: dept.is_active ? "Department deactivated" : "Department activated",
      });
      await load();
    } catch (err) {
      notify({ tone: "error", title: "Action failed", description: err instanceof Error ? err.message : "" });
    }
  }

  async function openArchive(dept: DepartmentCard) {
    try {
      const imp = await getDepartmentImpact(dept.id);
      setImpact(imp);
    } catch (err) {
      notify({ tone: "error", title: "Impact check failed", description: err instanceof Error ? err.message : "" });
    }
  }

  async function confirmArchive() {
    if (!impact) return;
    setArchiving(true);
    try {
      const res = await archiveDepartment(impact.department_id);
      notify({ tone: "success", title: "Department archived", description: res.message });
      setImpact(null);
      await load();
    } catch (err) {
      notify({ tone: "error", title: "Archive failed", description: err instanceof Error ? err.message : "" });
    } finally {
      setArchiving(false);
    }
  }

  const columns: TableColumn<DepartmentCard>[] = [
    { key: "code", header: "Code", render: (d) => <Badge tone="navy">{d.code}</Badge> },
    {
      key: "name",
      header: "Department",
      render: (d) => (
        <div>
          <p className="font-semibold text-slate-900">{d.name}</p>
          <p className="text-xs text-slate-500">{d.description || "—"}</p>
        </div>
      ),
    },
    { key: "zis", header: "ZIs", render: (d) => d.total_zis },
    { key: "gis", header: "GIs", render: (d) => d.total_gis },
    { key: "pts", header: "Points", render: (d) => d.total_points },
    { key: "emp", header: "Employees", render: (d) => d.total_employees },
    {
      key: "status",
      header: "Status",
      render: (d) => (
        <Badge tone={d.status === "active" ? "success" : d.status === "inactive" ? "warning" : "neutral"}>
          {d.status.toUpperCase()}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (d) =>
        d.status === "archived" ? (
          <span className="text-xs text-slate-400">Archived</span>
        ) : (
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => openEdit(d)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void toggleActive(d)}>
              <Power className="h-3.5 w-3.5" aria-hidden="true" /> {d.is_active ? "Deactivate" : "Activate"}
            </Button>
            <Button variant="danger" size="sm" onClick={() => void openArchive(d)}>
              <Archive className="h-3.5 w-3.5" aria-hidden="true" /> Delete
            </Button>
          </div>
        ),
    },
  ];

  return (
    <HodPortalShell title="Departments" subtitle="Create, edit, activate, and safely archive departments">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Show archived departments
          </label>
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add Department
          </Button>
        </div>

        <DataTable columns={columns} rows={depts} rowKey={(d) => d.id} loading={loading} emptyMessage="No departments found." />
      </div>

      <Modal
        open={formOpen}
        title={editing ? "Edit Department" : "Add Department"}
        onClose={() => setFormOpen(false)}
        size="sm"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {!editing && (
            <div>
              <label htmlFor="dept_code" className="mb-1.5 block text-sm font-medium text-slate-700">Code</label>
              <input
                id="dept_code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. FIRE"
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0f2544] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label htmlFor="dept_name" className="mb-1.5 block text-sm font-medium text-slate-700">Name</label>
            <input
              id="dept_name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Fire & Rescue Department"
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0f2544] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="dept_desc" className="mb-1.5 block text-sm font-medium text-slate-700">Description</label>
            <textarea
              id="dept_desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0f2544] focus:outline-none"
            />
          </div>
          {formError && <AlertBanner tone="error" message={formError} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(impact)}
        title="Delete / Archive Department"
        description={impact ? impact.warning : ""}
        secondStepPrompt={
          impact
            ? `Final confirmation: Archive '${impact.name}' (${impact.code})? Historical data will remain preserved and this action is recorded in the audit log.`
            : ""
        }
        confirmLabel="Confirm Archive"
        requireDoubleConfirm
        loading={archiving}
        onClose={() => setImpact(null)}
        onConfirm={() => void confirmArchive()}
      />
    </HodPortalShell>
  );
}
