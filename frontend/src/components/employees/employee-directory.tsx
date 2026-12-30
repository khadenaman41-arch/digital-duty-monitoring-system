"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, Copy, History, Pencil, Phone, Plus, Power, RotateCcw, UserX } from "lucide-react";
import { FaceRegistrationModal } from "@/components/faces/face-registration-modal";
import { MarkAttendanceModal } from "@/components/faces/mark-attendance-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, FilterSelect, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { AlertBanner, PageLoader } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  createEmployee,
  getEmployeeFilters,
  getEmployeeHistory,
  listEmployeeDirectory,
  updateEmployee,
  type DirectoryFilterOptions,
  type EmployeeDirectoryItem,
  type EmployeeHistoryResponse,
} from "@/lib/employees-api";
import { markEmployeeAbsent } from "@/lib/gi-api";

export function EmployeeDirectory({
  role,
  showMarkAbsent = false,
  showMarkAttendance = false,
  hideActions = false,
}: {
  role: "hod" | "zi" | "gi";
  showMarkAbsent?: boolean;
  showMarkAttendance?: boolean;
  hideActions?: boolean;
}) {
  const { notify } = useToast();
  const [filters, setFilters] = useState<DirectoryFilterOptions | null>(null);
  const [items, setItems] = useState<EmployeeDirectoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [designationFilter, setDesignationFilter] = useState("");
  const [ziFilter, setZiFilter] = useState("");
  const [giFilter, setGiFilter] = useState("");
  const [pointFilter, setPointFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeDirectoryItem | null>(null);
  const [empCode, setEmpCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [contact, setContact] = useState("");
  const [altContact, setAltContact] = useState("");
  const [designation, setDesignation] = useState("Team Member");
  const [joiningDate, setJoiningDate] = useState("");
  const [deptId, setDeptId] = useState("");
  const [ziId, setZiId] = useState("");
  const [giId, setGiId] = useState("");
  const [pointId, setPointId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Mandatory 2-step face scan state for new employee registration (ZI/GI only)
  const [createStep, setCreateStep] = useState<1 | 2>(1);
  const [faceSamples, setFaceSamples] = useState<string[]>([]);
  const [faceConsent, setFaceConsent] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopRegCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamActive(false);
  }, []);

  useEffect(() => {
    if (!formOpen) stopRegCamera();
    return () => stopRegCamera();
  }, [formOpen, stopRegCamera]);

  async function startRegCamera() {
    setFormError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
    } catch {
      setFormError("Camera access denied or unavailable. Please allow camera permission to scan face.");
    }
  }

  function captureRegSample() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || faceSamples.length >= 5) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setFaceSamples((prev) => [...prev, canvas.toDataURL("image/jpeg", 0.9)]);
    setFormError(null);
  }

  const [historyData, setHistoryData] = useState<EmployeeHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [absentTarget, setAbsentTarget] = useState<EmployeeDirectoryItem | null>(null);
  const [faceTarget, setFaceTarget] = useState<EmployeeDirectoryItem | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<EmployeeDirectoryItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [opts, list] = await Promise.all([
        getEmployeeFilters(),
        listEmployeeDirectory({
          search,
          designation: designationFilter || undefined,
          zi_id: ziFilter ? Number(ziFilter) : undefined,
          gi_id: giFilter ? Number(giFilter) : undefined,
          point_id: pointFilter ? Number(pointFilter) : undefined,
          active_only: statusFilter === "all" ? undefined : statusFilter === "active",
          page,
          page_size: 15,
        }),
      ]);
      setFilters(opts);
      setItems(list.items);
      setTotal(list.total);
      setTotalPages(list.total_pages);
      if (!deptId && opts.departments.length > 0) setDeptId(String(opts.departments[0].id));
    } catch (err) {
      notify({
        tone: "error",
        title: "Directory load failed",
        description: err instanceof Error ? err.message : "",
      });
    } finally {
      setLoading(false);
    }
  }, [deptId, designationFilter, giFilter, notify, page, pointFilter, search, statusFilter, ziFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setEmpCode("");
    setFullName("");
    setContact("");
    setAltContact("");
    setDesignation("Team Member");
    setJoiningDate("");
    setZiId("");
    setGiId("");
    setPointId("");
    setCreateStep(1);
    setFaceSamples([]);
    setFaceConsent(false);
    stopRegCamera();
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(emp: EmployeeDirectoryItem) {
    setEditing(emp);
    setFullName(emp.full_name);
    setContact(emp.contact_number);
    setAltContact(emp.alternate_contact_number || "");
    setDesignation(emp.designation);
    setJoiningDate(emp.joining_date || "");
    setFormError(null);
    setFormOpen(true);
  }

  async function openHistory(emp: EmployeeDirectoryItem) {
    setHistoryLoading(true);
    try {
      setHistoryData(await getEmployeeHistory(emp.id));
    } catch (err) {
      notify({ tone: "error", title: "Could not load history", description: err instanceof Error ? err.message : "" });
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    if (!editing && createStep === 1) {
      if (!empCode.trim() || !fullName.trim() || !contact.trim() || !designation.trim()) {
        setFormError("Fill all required employee details before scanning the face.");
        return;
      }
      setCreateStep(2);
      return;
    }

    if (!editing) {
      if (faceSamples.length < 3) {
        setFormError("Capture at least 3 clear face scan samples to register this employee.");
        return;
      }
      if (!faceConsent) {
        setFormError("Confirm employee biometric consent before saving.");
        return;
      }
    }

    setSaving(true);
    try {
      if (editing) {
        await updateEmployee(editing.id, {
          full_name: fullName.trim(),
          contact_number: contact.trim(),
          alternate_contact_number: altContact.trim(),
          designation: designation.trim(),
          joining_date: joiningDate || undefined,
        });
        notify({ tone: "success", title: "Employee updated" });
      } else {
        await createEmployee({
          employee_id: empCode.trim(),
          full_name: fullName.trim(),
          contact_number: contact.trim(),
          alternate_contact_number: altContact.trim() || undefined,
          designation: designation.trim(),
          joining_date: joiningDate || undefined,
          gi_id: role === "zi" && giId ? Number(giId) : undefined,
          point_id: role === "zi" && pointId ? Number(pointId) : undefined,
          consent_confirmed: faceConsent,
          face_images_base64: faceSamples,
        });
        stopRegCamera();
        notify({
          tone: "success",
          title: "Employee registered with face scan",
          description: `${empCode.trim()} saved with ${faceSamples.length} encrypted SFace embeddings.`,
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

  async function toggleActive(emp: EmployeeDirectoryItem) {
    try {
      await updateEmployee(emp.id, { is_active: !emp.is_active });
      notify({ tone: "success", title: emp.is_active ? "Employee deactivated" : "Employee activated" });
      await load();
    } catch (err) {
      notify({ tone: "error", title: "Status update failed", description: err instanceof Error ? err.message : "" });
    }
  }

  async function handleMarkAbsent() {
    if (!absentTarget) return;
    setSaving(true);
    try {
      await markEmployeeAbsent({ employee_pk: absentTarget.id });
      notify({ tone: "info", title: `Marked ${absentTarget.full_name} absent today` });
      setAbsentTarget(null);
    } catch (err) {
      notify({ tone: "error", title: "Could not mark absent", description: err instanceof Error ? err.message : "" });
      setAbsentTarget(null);
    } finally {
      setSaving(false);
    }
  }

  const columns: TableColumn<EmployeeDirectoryItem>[] = [
    { key: "code", header: "Employee ID", render: (e) => <span className="font-mono text-xs font-semibold text-[#0f2544]">{e.employee_id}</span> },
    {
      key: "name",
      header: "Employee",
      render: (e) => (
        <div>
          <button
            type="button"
            onClick={() => void openHistory(e)}
            className="text-left font-medium text-[#0f2544] underline-offset-2 transition hover:text-sky-700 hover:underline focus-visible:outline-none focus-visible:underline"
          >
            {e.full_name}
          </button>
          <p className="text-xs text-slate-500">{e.designation}</p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact Directory",
      render: (e) => (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs">{e.contact_number}</span>
            <button
              type="button"
              aria-label="Copy primary number"
              onClick={() => {
                void navigator.clipboard?.writeText(e.contact_number);
                notify({ tone: "info", title: "Copied", description: e.contact_number });
              }}
              className="rounded p-1 text-slate-500 hover:bg-slate-100"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <a href={`tel:${e.contact_number}`} aria-label="Call primary number" className="rounded p-1 text-emerald-600 hover:bg-emerald-50">
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
          {e.alternate_contact_number && (
            <p className="font-mono text-[11px] text-slate-500">Alt: {e.alternate_contact_number}</p>
          )}
        </div>
      ),
    },
    { key: "assign", header: "ZI / GI / Point", render: (e) => `${e.zi_name || "—"} / ${e.gi_name || "—"} / ${e.point_code || "—"}` },
    { key: "face", header: "Face", render: (e) => <Badge tone={e.face_registration_status === "registered" ? "success" : "warning"}>{e.face_registration_status}</Badge> },
    { key: "status", header: "Status", render: (e) => <Badge tone={e.is_active ? "success" : "warning"}>{e.is_active ? "ACTIVE" : "INACTIVE"}</Badge> },
    ...(!hideActions
      ? [
          {
            key: "actions",
            header: "Actions",
            render: (e: EmployeeDirectoryItem) => (
              <div className="flex flex-wrap items-center gap-1.5">
                {showMarkAttendance && e.is_active && (
                  <Button
                    size="sm"
                    disabled={e.face_registration_status !== "registered"}
                    title={
                      e.face_registration_status !== "registered"
                        ? "Scan & register employee face first before marking Present/Half Day"
                        : "Verify live face to mark Present or Half Day"
                    }
                    onClick={() => setVerifyTarget(e)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                    {e.face_registration_status === "registered" ? "Mark Attendance" : "Face Pending"}
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setFaceTarget(e)}>
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Face
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void openHistory(e)}>
                  <History className="h-3.5 w-3.5" aria-hidden="true" /> View
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEdit(e)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void toggleActive(e)}>
                  <Power className="h-3.5 w-3.5" aria-hidden="true" /> {e.is_active ? "Disable" : "Enable"}
                </Button>
                {showMarkAbsent && e.is_active && (
                  <Button variant="danger" size="sm" onClick={() => setAbsentTarget(e)}>
                    <UserX className="h-3.5 w-3.5" aria-hidden="true" /> Absent
                  </Button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            value={search}
            onChange={(v) => { setSearch(v); setPage(1); }}
            placeholder="Search name, employee ID, mobile, designation..."
          />
          {role !== "hod" ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add Employee (Face Scan)
            </Button>
          ) : (
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
              New employees are added with face scan by ZI / GI accounts.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {role === "hod" && filters && (
            <FilterSelect
              label="ZI"
              value={ziFilter}
              onChange={(v) => { setZiFilter(v); setPage(1); }}
              options={[{ label: "All", value: "" }, ...filters.zis.map((z) => ({ label: z.label, value: String(z.id) }))]}
            />
          )}
          {role !== "gi" && filters && (
            <FilterSelect
              label="GI"
              value={giFilter}
              onChange={(v) => { setGiFilter(v); setPage(1); }}
              options={[{ label: "All", value: "" }, ...filters.gis.map((g) => ({ label: g.label, value: String(g.id) }))]}
            />
          )}
          {filters && (
            <FilterSelect
              label="Point"
              value={pointFilter}
              onChange={(v) => { setPointFilter(v); setPage(1); }}
              options={[{ label: "All", value: "" }, ...filters.points.map((p) => ({ label: p.label, value: String(p.id) }))]}
            />
          )}
          {filters && filters.designations.length > 0 && (
            <FilterSelect
              label="Designation"
              value={designationFilter}
              onChange={(v) => { setDesignationFilter(v); setPage(1); }}
              options={[{ label: "All", value: "" }, ...filters.designations.map((d) => ({ label: d, value: d }))]}
            />
          )}
          <FilterSelect
            label="Status"
            value={statusFilter}
            onChange={(v) => { setStatusFilter(v); setPage(1); }}
            options={[
              { label: "All", value: "all" },
              { label: "Active", value: "active" },
              { label: "Inactive", value: "inactive" },
            ]}
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(e) => e.id}
        loading={loading}
        emptyMessage="No employees match the current filters."
      />
      <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />

      <Modal
        open={formOpen}
        title={
          editing
            ? `Edit ${editing.full_name}`
            : createStep === 1
              ? "Add Employee — Step 1 of 2: Details"
              : "Add Employee — Step 2 of 2: Mandatory Face Scan"
        }
        onClose={() => {
          stopRegCamera();
          setFormOpen(false);
        }}
        size={editing ? "md" : "lg"}
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {(editing || createStep === 1) && (
            <>
              {!editing && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Employee ID</label>
                    <input required value={empCode} onChange={(e) => setEmpCode(e.target.value)} placeholder="EMP-101" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Joining Date (optional)</label>
                    <input type="date" value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
                  <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Designation</label>
                  <input required value={designation} onChange={(e) => setDesignation(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Indian Mobile Number</label>
                  <input required value={contact} onChange={(e) => setContact(e.target.value)} placeholder="9876543210" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Alternate Mobile (optional)</label>
                  <input value={altContact} onChange={(e) => setAltContact(e.target.value)} placeholder="9876543211" className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
              </div>
              {!editing && role === "zi" && filters && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Assign GI</label>
                    <select value={giId} onChange={(e) => setGiId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                      <option value="">Unassigned</option>
                      {filters.gis.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Assign Point</label>
                    <select value={pointId} onChange={(e) => setPointId(e.target.value)} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                      <option value="">Unassigned</option>
                      {filters.points.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                  </div>
                </div>
              )}
            </>
          )}

          {!editing && createStep === 2 && (
            <div className="space-y-3">
              <AlertBanner
                tone="info"
                message={`Scanning face for ${fullName} (${empCode}). Capture 3–5 clear samples with only ONE face visible (front, slight left, slight right).`}
              />
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
                <video ref={videoRef} playsInline muted className="aspect-video w-full object-cover" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!camActive ? (
                  <Button type="button" onClick={() => void startRegCamera()}>
                    <Camera className="h-4 w-4" aria-hidden="true" /> Open Camera
                  </Button>
                ) : (
                  <>
                    <Button type="button" onClick={captureRegSample} disabled={faceSamples.length >= 5}>
                      <Camera className="h-4 w-4" aria-hidden="true" /> Capture Sample ({faceSamples.length}/5)
                    </Button>
                    <Button type="button" variant="secondary" onClick={stopRegCamera}>
                      Stop Camera
                    </Button>
                  </>
                )}
                {faceSamples.length > 0 && (
                  <Button type="button" variant="secondary" onClick={() => setFaceSamples([])}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset Samples
                  </Button>
                )}
                <Badge tone={faceSamples.length >= 3 ? "success" : "warning"} className="ml-auto">
                  {faceSamples.length}/3 minimum samples
                </Badge>
              </div>
              {faceSamples.length > 0 && (
                <div className="grid grid-cols-5 gap-2">
                  {faceSamples.map((src, i) => (
                    <img
                      key={i}
                      src={src}
                      alt={`Face sample ${i + 1}`}
                      className="h-16 w-full rounded-lg border border-slate-200 object-cover"
                    />
                  ))}
                </div>
              )}
              <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={faceConsent}
                  onChange={(e) => setFaceConsent(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm the employee has given explicit consent to securely store encrypted face embeddings for attendance verification.
                </span>
              </label>
            </div>
          )}

          {formError && <AlertBanner tone="error" message={formError} />}
          <div className="flex justify-end gap-2">
            {!editing && createStep === 2 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  stopRegCamera();
                  setFormError(null);
                  setCreateStep(1);
                }}
              >
                ← Back
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  stopRegCamera();
                  setFormOpen(false);
                }}
              >
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              loading={saving}
              disabled={!editing && createStep === 2 && (faceSamples.length < 3 || !faceConsent)}
            >
              {editing ? "Save Changes" : createStep === 1 ? "Next: Scan Face →" : "Register Employee"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={historyLoading || Boolean(historyData)}
        title={historyData ? `${historyData.employee.full_name} — ${historyData.employee.employee_id}` : "Employee Details"}
        onClose={() => setHistoryData(null)}
        size="lg"
      >
        {historyLoading || !historyData ? (
          <PageLoader label="Loading employee details..." />
        ) : (
          <div className="space-y-5 text-sm">
            {/* Full Employee ID & Profile Details Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Employee ID</span>
                  <p className="font-mono text-lg font-bold text-[#0f2544]">{historyData.employee.employee_id}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone={historyData.employee.is_active ? "success" : "warning"}>
                    {historyData.employee.is_active ? "ACTIVE" : "INACTIVE"}
                  </Badge>
                  <Badge tone={historyData.employee.face_registration_status === "registered" ? "success" : "warning"}>
                    Face: {historyData.employee.face_registration_status}
                  </Badge>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <span className="block text-slate-500">Full Name</span>
                  <strong className="text-slate-900">{historyData.employee.full_name}</strong>
                </div>
                <div>
                  <span className="block text-slate-500">Designation</span>
                  <strong className="text-slate-900">{historyData.employee.designation}</strong>
                </div>
                <div>
                  <span className="block text-slate-500">Joining Date</span>
                  <strong className="text-slate-900">{historyData.employee.joining_date || "—"}</strong>
                </div>
                <div>
                  <span className="block text-slate-500">Department</span>
                  <strong className="text-slate-900">{historyData.employee.department_name || "—"}</strong>
                </div>
                <div>
                  <span className="block text-slate-500">Assigned ZI / GI</span>
                  <strong className="text-slate-900">
                    {historyData.employee.zi_name || "—"} / {historyData.employee.gi_name || "—"}
                  </strong>
                </div>
                <div>
                  <span className="block text-slate-500">Assigned Point</span>
                  <strong className="text-slate-900">{historyData.employee.point_code || "Unassigned"}</strong>
                </div>
                <div>
                  <span className="block text-slate-500">Primary Mobile</span>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <strong className="font-mono text-slate-900">{historyData.employee.contact_number}</strong>
                    <button
                      type="button"
                      aria-label="Copy mobile number"
                      onClick={() => {
                        void navigator.clipboard?.writeText(historyData.employee.contact_number);
                        notify({ tone: "info", title: "Copied", description: historyData.employee.contact_number });
                      }}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <a
                      href={`tel:${historyData.employee.contact_number}`}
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
                    {historyData.employee.alternate_contact_number || "—"}
                  </strong>
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-slate-900">Contact Number Change History</h3>
              {historyData.employee.contact_number_history.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No contact number changes recorded.</p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {historyData.employee.contact_number_history.map((h, i) => (
                    <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                      <strong>{h.field}</strong>: {h.old || "—"} → {h.new || "—"} by <code>{h.changed_by}</code> on {h.changed_at.slice(0, 19).replace("T", " ")}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">Recent Attendance ({historyData.recent_attendance.length})</h3>
              {historyData.recent_attendance.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No attendance records yet.</p>
              ) : (
                <ul className="mt-2 grid gap-1.5 text-xs sm:grid-cols-2">
                  {historyData.recent_attendance.map((a, i) => (
                    <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                      {a.date}: <strong>{a.status.replace("_", " ").toUpperCase()}</strong> ({a.face_verified ? "Face verified" : "No face"})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">Activity Trail ({historyData.activity_events.length})</h3>
              {historyData.activity_events.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No activity events recorded.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-xs">
                  {historyData.activity_events.map((ev, i) => (
                    <li key={i} className="text-slate-600">
                      <code>{ev.action}</code> ({ev.user_role}) · {ev.created_at.slice(0, 19).replace("T", " ")}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(absentTarget)}
        title="Mark Employee Absent"
        description={absentTarget ? `Mark ${absentTarget.full_name} (${absentTarget.employee_id}) as Absent for today?` : ""}
        confirmLabel="Mark Absent"
        loading={saving}
        onClose={() => setAbsentTarget(null)}
        onConfirm={() => void handleMarkAbsent()}
      />

      <FaceRegistrationModal
        employeePk={faceTarget?.id ?? null}
        employeeCode={faceTarget?.employee_id ?? ""}
        employeeName={faceTarget?.full_name ?? ""}
        onClose={() => setFaceTarget(null)}
        onUpdated={() => void load()}
      />

      <MarkAttendanceModal
        employeePk={verifyTarget?.id ?? null}
        employeeCode={verifyTarget?.employee_id ?? ""}
        employeeName={verifyTarget?.full_name ?? ""}
        onClose={() => setVerifyTarget(null)}
        onMarked={() => void load()}
      />
    </div>
  );
}
