"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { EmployeeDetailModal, EmployeeNameButton, type SelectedEmployeeRef } from "@/components/employees/employee-detail-modal";
import { DataTable, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

interface TransferEmployeeOption {
  id: number;
  employee_id: string;
  full_name: string;
  designation: string;
  department_id: number;
  department_name: string;
  zi_id: number | null;
  zi_name: string | null;
  gi_id: number | null;
  gi_name: string | null;
  point_id: number | null;
  point_code: string | null;
  point_name: string | null;
}

interface TransferPointOption {
  point_id: number;
  point_code: string;
  point_name: string;
  department_id: number;
  department_name: string;
  zi_id: number;
  zi_name: string;
  gi_id: number;
  gi_name: string;
}

interface TransferOptionsResponse {
  can_transfer: boolean;
  role: string;
  employees: TransferEmployeeOption[];
  destination_points: TransferPointOption[];
}

interface StaffTransferItem {
  id: number;
  employee_pk: number;
  employee_code: string;
  employee_name: string;
  from_department_name: string | null;
  to_department_name: string;
  from_zi_name: string | null;
  to_zi_name: string | null;
  from_gi_name: string | null;
  to_gi_name: string | null;
  from_point_code: string | null;
  from_point_name: string | null;
  to_point_code: string | null;
  to_point_name: string | null;
  transfer_date: string;
  reason: string;
  transferred_by_name: string | null;
  created_at: string;
}

interface PaginatedTransfersResponse {
  items: StaffTransferItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function TransfersWorkspace() {
  const { notify } = useToast();
  const [options, setOptions] = useState<TransferOptionsResponse | null>(null);
  const [data, setData] = useState<PaginatedTransfersResponse>({
    items: [],
    total: 0,
    page: 1,
    page_size: 15,
    total_pages: 1,
  });
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedEmp, setSelectedEmp] = useState<SelectedEmployeeRef | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [employeePk, setEmployeePk] = useState("");
  const [toPointId, setToPointId] = useState("");
  const [transferDate, setTransferDate] = useState(todayIso());
  const [reason, setReason] = useState("");
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/transfers/options", {
        credentials: "include",
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load transfer options.");
      setOptions(body as TransferOptionsResponse);
    } catch (error) {
      notify({
        tone: "error",
        title: "Failed to load transfer options",
        description: error instanceof Error ? error.message : "",
      });
    }
  }, [notify]);

  const loadTransfers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: "15",
      });
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/v1/transfers?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Could not load transfer history.");
      setData(body as PaginatedTransfersResponse);
    } catch (error) {
      notify({
        tone: "error",
        title: "Failed to load transfers",
        description: error instanceof Error ? error.message : "",
      });
    } finally {
      setLoading(false);
    }
  }, [notify, page, search]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    void loadTransfers();
  }, [loadTransfers]);

  const selectedEmployee = useMemo(
    () => options?.employees.find((e) => String(e.id) === employeePk) ?? null,
    [options, employeePk]
  );

  const eligiblePoints = useMemo(() => {
    if (!options) return [];
    if (!selectedEmployee) return options.destination_points;
    return options.destination_points.filter(
      (pt) =>
        !(
          pt.point_id === selectedEmployee.point_id &&
          pt.gi_id === selectedEmployee.gi_id &&
          pt.zi_id === selectedEmployee.zi_id &&
          pt.department_id === selectedEmployee.department_id
        )
    );
  }, [options, selectedEmployee]);

  const selectedPoint = useMemo(
    () => eligiblePoints.find((p) => String(p.point_id) === toPointId) ?? null,
    [eligiblePoints, toPointId]
  );

  function openNewTransfer() {
    setEmployeePk("");
    setToPointId("");
    setTransferDate(todayIso());
    setReason("");
    setFormErr(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormErr(null);
    if (!employeePk || !toPointId) {
      setFormErr("Select both an employee and a destination point.");
      return;
    }
    if (reason.trim().length < 5) {
      setFormErr("Transfer reason must be at least 5 characters.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/v1/transfers", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employee_pk: Number(employeePk),
          to_point_id: Number(toPointId),
          transfer_date: transferDate,
          reason: reason.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || "Transfer failed.");
      notify({
        tone: "success",
        title: "Transfer completed",
        description: `${body.employee_code} moved to ${body.to_point_code || "new point"}. Previous attendance preserved.`,
      });
      setModalOpen(false);
      await Promise.all([loadOptions(), loadTransfers()]);
    } catch (error) {
      setFormErr(error instanceof Error ? error.message : "Could not complete transfer.");
    } finally {
      setSaving(false);
    }
  }

  const columns: TableColumn<StaffTransferItem>[] = [
    {
      key: "date",
      header: "Transfer Date",
      render: (t) => <span className="font-mono text-xs text-slate-800">{t.transfer_date}</span>,
    },
    {
      key: "employee",
      header: "Employee",
      render: (t) => (
        <div className="min-w-[140px]">
          <EmployeeNameButton
            name={t.employee_name}
            onClick={() => setSelectedEmp({ pk: t.employee_pk, code: t.employee_code, name: t.employee_name })}
          />
          <div className="text-xs text-slate-500">{t.employee_code}</div>
        </div>
      ),
    },
    {
      key: "route",
      header: "Point Assignment",
      render: (t) => (
        <div className="flex items-center gap-1.5">
          <Badge tone="neutral">{t.from_point_code || "Unassigned"}</Badge>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <Badge tone="navy">{t.to_point_code || "—"}</Badge>
        </div>
      ),
    },
    {
      key: "officers",
      header: "ZI / GI Update",
      render: (t) => (
        <div className="text-xs text-slate-600">
          <div>
            <span className="font-medium text-slate-700">From:</span>{" "}
            {t.from_zi_name || "—"} / {t.from_gi_name || "—"}
          </div>
          <div>
            <span className="font-medium text-slate-700">To:</span>{" "}
            {t.to_zi_name || "—"} / {t.to_gi_name || "—"}
          </div>
        </div>
      ),
    },
    {
      key: "reason",
      header: "Reason",
      render: (t) => <span className="block max-w-[260px] whitespace-normal text-xs text-slate-700">{t.reason}</span>,
    },
    {
      key: "by",
      header: "Transferred By",
      render: (t) => <span className="text-xs text-slate-600">{t.transferred_by_name || "System"}</span>,
    },
  ];

  const canTransfer = Boolean(options?.can_transfer);

  return (
    <div className="space-y-5">
      <AlertBanner
        tone="info"
        message={
          canTransfer
            ? "Transfers update the employee's active Point, GI, and ZI assignment while strictly preserving all prior attendance records and registered face embeddings."
            : "Read-only view of staff transfers involving your assigned point. Contact your ZI or HOD to request a transfer."
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search employee, point, or reason..."
        />
        {canTransfer && (
          <Button onClick={openNewTransfer}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New Transfer
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        rows={data.items}
        rowKey={(t) => t.id}
        loading={loading}
        emptyMessage="No staff transfer records found in your authorized scope."
      />

      {data.total > 0 && (
        <Pagination
          page={data.page}
          totalPages={data.total_pages}
          totalItems={data.total}
          onPageChange={setPage}
        />
      )}

      <Modal
        open={modalOpen}
        title="Execute Staff Transfer"
        description="Assign an employee to another allocated point. Historical attendance remains untouched."
        onClose={() => setModalOpen(false)}
        size="md"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="transfer_emp" className="mb-1 block text-xs font-medium text-slate-700">
              Employee
            </label>
            <select
              id="transfer_emp"
              value={employeePk}
              onChange={(e) => {
                setEmployeePk(e.target.value);
                setToPointId("");
              }}
              required
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            >
              <option value="">Select active employee...</option>
              {(options?.employees ?? []).map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employee_id} — {emp.full_name} ({emp.point_code || "Unassigned"})
                </option>
              ))}
            </select>
            {selectedEmployee && (
              <p className="mt-1.5 text-xs text-slate-500">
                Current: <strong>{selectedEmployee.point_code || "Unassigned"}</strong> · ZI:{" "}
                {selectedEmployee.zi_name || "—"} · GI: {selectedEmployee.gi_name || "—"} ·{" "}
                {selectedEmployee.department_name}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="transfer_point" className="mb-1 block text-xs font-medium text-slate-700">
              Destination Point
            </label>
            <select
              id="transfer_point"
              value={toPointId}
              onChange={(e) => setToPointId(e.target.value)}
              required
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            >
              <option value="">Select destination point...</option>
              {eligiblePoints.map((pt) => (
                <option key={pt.point_id} value={pt.point_id}>
                  {pt.point_code} — {pt.point_name} ({pt.zi_name} / {pt.gi_name})
                </option>
              ))}
            </select>
            {selectedPoint && (
              <p className="mt-1.5 text-xs text-slate-500">
                New Assignment: <strong>{selectedPoint.point_code}</strong> · ZI:{" "}
                {selectedPoint.zi_name} · GI: {selectedPoint.gi_name} · {selectedPoint.department_name}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="transfer_date" className="mb-1 block text-xs font-medium text-slate-700">
              Transfer Date
            </label>
            <input
              id="transfer_date"
              type="date"
              value={transferDate}
              onChange={(e) => setTransferDate(e.target.value)}
              required
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            />
          </div>

          <div>
            <label htmlFor="transfer_reason" className="mb-1 block text-xs font-medium text-slate-700">
              Transfer Reason
            </label>
            <textarea
              id="transfer_reason"
              rows={3}
              minLength={5}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Explain the operational reason for this transfer..."
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15"
            />
          </div>

          {formErr && <AlertBanner tone="error" message={formErr} />}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Confirm Transfer
            </Button>
          </div>
        </form>
      </Modal>
      <EmployeeDetailModal target={selectedEmp} onClose={() => setSelectedEmp(null)} />
    </div>
  );
}
