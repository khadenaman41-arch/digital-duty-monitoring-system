"use client";

import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { EmployeeDirectory } from "@/components/employees/employee-directory";
import { GiPortalShell } from "@/components/gi/gi-portal-shell";
import { AlertBanner } from "@/components/ui/feedback";
import { Button } from "@/components/ui/primitives";

export default function GiEmployeesPage() {
  return (
    <GiPortalShell title="Assigned Employees & Contacts" subtitle="Directory of employees assigned to your point">
      <div className="space-y-4">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <AlertBanner
            tone="info"
            className="flex-1"
            message="All employee actions (Mark Attendance, Face Scan, Edit, History, Disable/Enable, and Absent) have been moved to the Attendance section."
          />
          <Link href="/dashboard/gi/attendance" className="shrink-0">
            <Button size="sm">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" /> Open Attendance
            </Button>
          </Link>
        </div>
        <EmployeeDirectory role="gi" hideActions />
      </div>
    </GiPortalShell>
  );
}
