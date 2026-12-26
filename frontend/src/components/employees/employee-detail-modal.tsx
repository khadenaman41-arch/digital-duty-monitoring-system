"use client";

import { useEffect, useState } from "react";
import { Copy, Phone } from "lucide-react";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  getEmployeeHistory,
  listEmployeeDirectory,
  type EmployeeHistoryResponse,
} from "@/lib/employees-api";

export interface SelectedEmployeeRef {
  pk?: number | null;
  code?: string | null;
  name?: string;
}

export function EmployeeNameButton({
  name,
  onClick,
}: {
  name: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left font-medium text-[#0f2544] underline-offset-2 transition hover:text-sky-700 hover:underline focus-visible:outline-none focus-visible:underline"
    >
      {name}
    </button>
  );
}

export function EmployeeDetailModal({
  target,
  onClose,
}: {
  target: SelectedEmployeeRef | null;
  onClose: () => void;
}) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<EmployeeHistoryResponse | null>(null);

  useEffect(() => {
    if (!target || (!target.pk && !target.code)) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    setData(null);

    const resolveAndLoad = async () => {
      try {
        let pk = target.pk ?? null;
        if (!pk && target.code) {
          const res = await listEmployeeDirectory({ search: target.code, page: 1, page_size: 10 });
          const exact = res.items.find(
            (item) => item.employee_id.toLowerCase() === target.code!.toLowerCase()
          );
          if (!exact) {
            throw new Error("Employee details not found or outside your authorized scope.");
          }
          pk = exact.id;
        }
        if (!pk) throw new Error("Employee identifier missing.");
        const detail = await getEmployeeHistory(pk);
        if (active) setData(detail);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load employee details.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void resolveAndLoad();
    return () => {
      active = false;
    };
  }, [target]);

  const open = Boolean(target);

  return (
    <Modal
      open={open}
      title={
        data
          ? `${data.employee.full_name} — ${data.employee.employee_id}`
          : target?.name
            ? `${target.name}${target.code ? ` — ${target.code}` : ""}`
            : "Employee Details"
      }
      onClose={onClose}
      size="lg"
    >
      {loading ? (
        <PageLoader label="Loading employee details..." />
      ) : error ? (
        <AlertBanner tone="error" message={error} />
      ) : data ? (
        <div className="space-y-5 text-sm">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Employee ID
                </span>
                <p className="font-mono text-lg font-bold text-[#0f2544]">
                  {data.employee.employee_id}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge tone={data.employee.is_active ? "success" : "warning"}>
                  {data.employee.is_active ? "ACTIVE" : "INACTIVE"}
                </Badge>
                <Badge
                  tone={
                    data.employee.face_registration_status === "registered" ? "success" : "warning"
                  }
                >
                  Face: {data.employee.face_registration_status}
                </Badge>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <span className="block text-slate-500">Full Name</span>
                <strong className="text-slate-900">{data.employee.full_name}</strong>
              </div>
              <div>
                <span className="block text-slate-500">Designation</span>
                <strong className="text-slate-900">{data.employee.designation}</strong>
              </div>
              <div>
                <span className="block text-slate-500">Joining Date</span>
                <strong className="text-slate-900">{data.employee.joining_date || "—"}</strong>
              </div>
              <div>
                <span className="block text-slate-500">Department</span>
                <strong className="text-slate-900">{data.employee.department_name || "—"}</strong>
              </div>
              <div>
                <span className="block text-slate-500">Assigned ZI / GI</span>
                <strong className="text-slate-900">
                  {data.employee.zi_name || "—"} / {data.employee.gi_name || "—"}
                </strong>
              </div>
              <div>
                <span className="block text-slate-500">Assigned Point</span>
                <strong className="text-slate-900">{data.employee.point_code || "Unassigned"}</strong>
              </div>
              <div>
                <span className="block text-slate-500">Primary Mobile</span>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <strong className="font-mono text-slate-900">
                    {data.employee.contact_number}
                  </strong>
                  <button
                    type="button"
                    aria-label="Copy mobile number"
                    onClick={() => {
                      void navigator.clipboard?.writeText(data.employee.contact_number);
                      notify({
                        tone: "info",
                        title: "Copied",
                        description: data.employee.contact_number,
                      });
                    }}
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <a
                    href={`tel:${data.employee.contact_number}`}
                    aria-label="Call mobile number"
                    className="rounded p-0.5 text-emerald-600 hover:bg-emerald-100"
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
              <div>
                <span className="block text-slate-500">Alternate Mobile</span>
                <strong className="font-mono text-slate-900">
                  {data.employee.alternate_contact_number || "—"}
                </strong>
              </div>
            </div>
          </div>

          <div>
            <h3 className="font-semibold text-slate-900">Contact Number Change History</h3>
            {data.employee.contact_number_history.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No contact number changes recorded.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {data.employee.contact_number_history.map((h, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                    <strong>{h.field}</strong>: {h.old || "—"} → {h.new || "—"} by{" "}
                    <code>{h.changed_by}</code> on {h.changed_at.slice(0, 19).replace("T", " ")}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="font-semibold text-slate-900">
              Recent Attendance ({data.recent_attendance.length})
            </h3>
            {data.recent_attendance.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No attendance records yet.</p>
            ) : (
              <ul className="mt-2 grid gap-1.5 text-xs sm:grid-cols-2">
                {data.recent_attendance.map((a, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                    {a.date}: <strong>{a.status.replace("_", " ").toUpperCase()}</strong> (
                    {a.face_verified ? "Face verified" : "No face"})
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="font-semibold text-slate-900">
              Transfers ({data.transfers.length})
            </h3>
            {data.transfers.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No transfers recorded.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {data.transfers.map((t, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                    <strong>{t.transfer_date}</strong>: {t.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="font-semibold text-slate-900">
              Activity Trail ({data.activity_events.length})
            </h3>
            {data.activity_events.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No activity events recorded.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-xs">
                {data.activity_events.map((ev, i) => (
                  <li key={i} className="text-slate-600">
                    <code>{ev.action}</code> ({ev.user_role}) ·{" "}
                    {ev.created_at.slice(0, 19).replace("T", " ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
