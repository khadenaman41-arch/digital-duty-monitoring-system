import { ApiError } from "@/lib/api";
import type { Paginated } from "@/lib/hod-api";

export interface ContactChangeEntry {
  field: string;
  old?: string | null;
  new?: string | null;
  changed_by: string;
  changed_at: string;
}

export interface EmployeeDirectoryItem {
  id: number;
  employee_id: string;
  full_name: string;
  contact_number: string;
  alternate_contact_number?: string | null;
  designation: string;
  joining_date?: string | null;
  department_id: number;
  department_name: string;
  zi_id?: number | null;
  zi_name?: string | null;
  gi_id?: number | null;
  gi_name?: string | null;
  point_id?: number | null;
  point_code?: string | null;
  face_registration_status: string;
  is_active: boolean;
  contact_number_history: ContactChangeEntry[];
}

export interface FilterOption {
  id: number;
  label: string;
}

export interface DirectoryFilterOptions {
  departments: FilterOption[];
  zis: FilterOption[];
  gis: FilterOption[];
  points: FilterOption[];
  designations: string[];
}

export interface EmployeeHistoryResponse {
  employee: EmployeeDirectoryItem;
  recent_attendance: Array<{
    date: string;
    status: string;
    face_verified: boolean;
    marked_at: string;
  }>;
  transfers: Array<{
    transfer_date: string;
    reason: string;
    from_point_id?: number | null;
    to_point_id?: number | null;
  }>;
  activity_events: Array<{
    action: string;
    user_role: string;
    created_at: string;
  }>;
}

async function empRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const detail =
      body && typeof body === "object" && "detail" in body
        ? String((body as { detail: unknown }).detail)
        : `Request failed (HTTP ${res.status})`;
    throw new ApiError(detail, res.status);
  }
  return body as T;
}

export const getEmployeeFilters = () =>
  empRequest<DirectoryFilterOptions>("/api/v1/employees/filters");

export const listEmployeeDirectory = (params: {
  search?: string;
  designation?: string;
  zi_id?: number;
  gi_id?: number;
  point_id?: number;
  active_only?: boolean;
  page?: number;
  page_size?: number;
}) => {
  const qs = new URLSearchParams({
    page: String(params.page ?? 1),
    page_size: String(params.page_size ?? 15),
  });
  if (params.search) qs.set("search", params.search);
  if (params.designation) qs.set("designation", params.designation);
  if (params.zi_id) qs.set("zi_id", String(params.zi_id));
  if (params.gi_id) qs.set("gi_id", String(params.gi_id));
  if (params.point_id) qs.set("point_id", String(params.point_id));
  if (params.active_only !== undefined) qs.set("active_only", String(params.active_only));
  return empRequest<Paginated<EmployeeDirectoryItem>>(`/api/v1/employees?${qs.toString()}`);
};

export const createEmployee = (body: {
  employee_id: string;
  full_name: string;
  contact_number: string;
  alternate_contact_number?: string;
  designation: string;
  joining_date?: string;
  department_id?: number;
  zi_id?: number;
  gi_id?: number;
  point_id?: number;
  consent_confirmed?: boolean;
  face_images_base64?: string[];
}) => empRequest<EmployeeDirectoryItem>("/api/v1/employees", { method: "POST", body: JSON.stringify(body) });

export const updateEmployee = (
  employeePk: number,
  body: {
    full_name?: string;
    contact_number?: string;
    alternate_contact_number?: string;
    designation?: string;
    joining_date?: string;
    is_active?: boolean;
  }
) => empRequest<EmployeeDirectoryItem>(`/api/v1/employees/${employeePk}`, { method: "PATCH", body: JSON.stringify(body) });

export const getEmployeeHistory = (employeePk: number) =>
  empRequest<EmployeeHistoryResponse>(`/api/v1/employees/${employeePk}/history`);
