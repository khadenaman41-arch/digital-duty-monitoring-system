"use client";

import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { EmployeeDirectory } from "@/components/employees/employee-directory";
import { AlertBanner } from "@/components/ui/feedback";

export default function GiEmployeesPage() {
  return (
    <GiPortalShell title="Assigned Employees & Contacts" subtitle="Manage employees assigned to your point">
      <div className="space-y-4">
        <AlertBanner
          tone="info"
          message="Click Mark Attendance for hands-free automatic live face scan + liveness check (no photo clicking needed). Absent can be marked directly."
        />
        <EmployeeDirectory role="gi" showMarkAbsent showMarkAttendance />
      </div>
    </GiPortalShell>
  );
}
