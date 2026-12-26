"use client";

import { HodPortalShell } from "@/components/hod/hod-portal-shell";
import { EmployeeDirectory } from "@/components/employees/employee-directory";

export default function HodEmployeesPage() {
  return (
    <HodPortalShell title="Employees & Contact Directory" subtitle="Search by name, ID, designation, ZI, GI, or point">
      <EmployeeDirectory role="hod" />
    </HodPortalShell>
  );
}
