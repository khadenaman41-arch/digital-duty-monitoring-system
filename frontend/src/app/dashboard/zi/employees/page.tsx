"use client";

import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { EmployeeDirectory } from "@/components/employees/employee-directory";

export default function ZiEmployeesPage() {
  return (
    <ZiPortalShell title="Employees & Contact Directory" subtitle="Zone-isolated employee management & contacts">
      <EmployeeDirectory role="zi" />
    </ZiPortalShell>
  );
}
