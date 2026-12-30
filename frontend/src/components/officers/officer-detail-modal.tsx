"use client";

import { Copy, MapPin, Phone, Shield, UserCog, Users } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

export interface OfficerDetailData {
  role: "zi" | "gi";
  code: string;
  fullName: string;
  departmentName?: string | null;
  zoneName?: string | null;
  ziName?: string | null;
  loginId?: string | null;
  contactNumber?: string | null;
  isActive?: boolean;
  assignedPoints?: string[] | number;
  assignedGis?: number;
  employeeCount?: number;
  presentToday?: number;
  absentToday?: number;
  halfDayToday?: number;
  markedToday?: number;
  present7d?: number;
  absent7d?: number;
  halfDay7d?: number;
  reportsSubmitted?: number;
}

export function OfficerNameButton({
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
      className="text-left font-medium text-[#0f2544] underline-offset-2 transition hover:text-sky-700 hover:underline focus-visible:outline-none focus-visible:underline dark:text-sky-300 dark:hover:text-sky-200"
    >
      {name}
    </button>
  );
}

export function OfficerDetailModal({
  officer,
  onClose,
}: {
  officer: OfficerDetailData | null;
  onClose: () => void;
}) {
  const { notify } = useToast();

  if (!officer) return null;

  const isZi = officer.role === "zi";
  const roleLabel = isZi ? "Zonal In-charge (ZI)" : "Ground Inspector (GI)";
  const hasTodayStats =
    officer.presentToday !== undefined ||
    officer.absentToday !== undefined ||
    officer.halfDayToday !== undefined;
  const has7dStats =
    officer.present7d !== undefined ||
    officer.absent7d !== undefined ||
    officer.halfDay7d !== undefined;

  return (
    <Modal
      open={Boolean(officer)}
      title={`${officer.fullName} — ${officer.code}`}
      description={roleLabel}
      onClose={onClose}
      size="md"
    >
      <div className="space-y-4 text-sm">
        {/* Top identity card */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0f2544] text-sky-300">
                {isZi ? (
                  <Shield className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <UserCog className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div>
                <p className="font-mono text-base font-bold text-[#0f2544] dark:text-sky-300">
                  {officer.code}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{roleLabel}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {officer.isActive !== undefined && (
                <Badge tone={officer.isActive ? "success" : "warning"}>
                  {officer.isActive ? "ACTIVE" : "INACTIVE"}
                </Badge>
              )}
              {officer.loginId ? (
                <Badge tone="info">ID: {officer.loginId}</Badge>
              ) : officer.loginId === null ? (
                <Badge tone="neutral">Login not linked</Badge>
              ) : null}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div>
              <span className="block text-slate-500 dark:text-slate-400">Full Name</span>
              <strong className="text-slate-900 dark:text-slate-100">{officer.fullName}</strong>
            </div>
            {officer.departmentName && (
              <div>
                <span className="block text-slate-500 dark:text-slate-400">Department</span>
                <strong className="text-slate-900 dark:text-slate-100">{officer.departmentName}</strong>
              </div>
            )}
            {officer.zoneName && (
              <div>
                <span className="block text-slate-500 dark:text-slate-400">Zone</span>
                <strong className="text-slate-900 dark:text-slate-100">{officer.zoneName}</strong>
              </div>
            )}
            {!isZi && officer.ziName && (
              <div>
                <span className="block text-slate-500 dark:text-slate-400">Reporting ZI</span>
                <strong className="text-slate-900 dark:text-slate-100">{officer.ziName}</strong>
              </div>
            )}
            <div>
              <span className="block text-slate-500 dark:text-slate-400">Contact Number</span>
              {officer.contactNumber ? (
                <div className="mt-0.5 flex items-center gap-1.5">
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {officer.contactNumber}
                  </strong>
                  <button
                    type="button"
                    aria-label="Copy mobile number"
                    onClick={() => {
                      void navigator.clipboard?.writeText(officer.contactNumber!);
                      notify({
                        tone: "info",
                        title: "Copied",
                        description: officer.contactNumber!,
                      });
                    }}
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <a
                    href={`tel:${officer.contactNumber}`}
                    aria-label="Call mobile number"
                    className="rounded p-0.5 text-emerald-600 hover:bg-emerald-100 dark:hover:bg-emerald-950"
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              ) : (
                <span className="text-slate-400">Not added</span>
              )}
            </div>
            <div>
              <span className="block text-slate-500 dark:text-slate-400">Login User ID</span>
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {officer.loginId || "Not linked"}
              </strong>
            </div>
          </div>
        </div>

        {/* Assignment / Workload Stats */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {officer.assignedPoints !== undefined && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                Assigned Points
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                {Array.isArray(officer.assignedPoints)
                  ? officer.assignedPoints.length > 0
                    ? officer.assignedPoints.join(", ")
                    : "—"
                  : officer.assignedPoints}
              </p>
            </div>
          )}
          {officer.assignedGis !== undefined && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <UserCog className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                Assigned GIs
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                {officer.assignedGis}
              </p>
            </div>
          )}
          {officer.employeeCount !== undefined && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <Users className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Employees
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                {officer.employeeCount}
              </p>
            </div>
          )}
        </div>

        {/* Today's attendance breakdown (ZI GIs table) */}
        {hasTodayStats && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/60">
            <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              Today&apos;s Attendance Marked
            </p>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg bg-emerald-50 p-2 dark:bg-emerald-950/50">
                <p className="text-emerald-700 dark:text-emerald-300">Present</p>
                <p className="text-base font-bold text-emerald-800 dark:text-emerald-200">
                  {officer.presentToday ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-red-50 p-2 dark:bg-red-950/50">
                <p className="text-red-700 dark:text-red-300">Absent</p>
                <p className="text-base font-bold text-red-800 dark:text-red-200">
                  {officer.absentToday ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-amber-50 p-2 dark:bg-amber-950/50">
                <p className="text-amber-700 dark:text-amber-300">Half Day</p>
                <p className="text-base font-bold text-amber-800 dark:text-amber-200">
                  {officer.halfDayToday ?? 0}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 7-day performance breakdown (Charts GI Performance table) */}
        {has7dStats && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/60">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span>Last 7 Days Performance</span>
              {officer.reportsSubmitted !== undefined && (
                <Badge tone="navy">Reports: {officer.reportsSubmitted}</Badge>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg bg-emerald-50 p-2 dark:bg-emerald-950/50">
                <p className="text-emerald-700 dark:text-emerald-300">Present</p>
                <p className="text-base font-bold text-emerald-800 dark:text-emerald-200">
                  {officer.present7d ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-red-50 p-2 dark:bg-red-950/50">
                <p className="text-red-700 dark:text-red-300">Absent</p>
                <p className="text-base font-bold text-red-800 dark:text-red-200">
                  {officer.absent7d ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-amber-50 p-2 dark:bg-amber-950/50">
                <p className="text-amber-700 dark:text-amber-300">Half Day</p>
                <p className="text-base font-bold text-amber-800 dark:text-amber-200">
                  {officer.halfDay7d ?? 0}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
