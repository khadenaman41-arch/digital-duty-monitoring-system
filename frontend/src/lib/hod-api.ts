import { ApiError } from "@/lib/api";

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface DepartmentCard {
  id: number;
  code: string;
  name: string;
  description: string;
  status: "active" | "inactive" | "archived";
  is_active: boolean;
  archived_at?: string | null;
  total_zis: number;
  total_gis: number;
  total_points: number;
  total_employees: number;
  present_today: number;
  absent_today: number;
  half_day_today: number;
}

export interface HodOverviewResponse {
  target_date: string;
  summary: {
    total_departments: number;
    total_zis: number;
    total_gis: number;
    total_points: number;
    total_employees: number;
    present_today: number;
    absent_today: number;
    half_day_today: number;
  };
  departments: DepartmentCard[];
}

export interface DepartmentImpact {
  department_id: number;
  code: string;
  name: string;
  zis: number;
  gis: number;
  points: number;
  employees: number;
  attendance_records: number;
  alerts: number;
  warning: string;
}

export interface ZiItem {
  id: number;
  zi_code: string;
  full_name: string;
  department_id: number;
  department_name: string;
  zone_name: string;
  contact_number?: string | null;
  login_id?: string | null;
  is_active: boolean;
  assigned_points: number;
  assigned_gis: number;
}

export interface GiItem {
  id: number;
  gi_code: string;
  full_name: string;
  department_id: number;
  department_name: string;
  zi_id?: number | null;
  zi_name?: string | null;
  contact_number?: string | null;
  login_id?: string | null;
  is_active: boolean;
  assigned_points: string[];
  employee_count: number;
}

export interface PointItem {
  id: number;
  department_id: number;
  department_name: string;
  point_code: string;
  point_name: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
  is_active: boolean;
  zi_id?: number | null;
  zi_name?: string | null;
  gi_id?: number | null;
  gi_name?: string | null;
  employee_count: number;
}

export interface EmployeeSummaryItem {
  id: number;
  employee_id: string;
  full_name: string;
  contact_number: string;
  designation: string;
  department_name: string;
  zi_name?: string | null;
  gi_name?: string | null;
  point_code?: string | null;
  face_registration_status: string;
  is_active: boolean;
}

export interface AttendanceSummaryItem {
  id: number;
  employee_code: string;
  employee_name: string;
  department_name: string;
  point_code?: string | null;
  gi_name?: string | null;
  attendance_date: string;
  status: "present" | "absent" | "half_day";
  face_verified: boolean;
  marked_at: string;
}

async function hodRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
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

export function getHodOverview(params?: { target_date?: string; include_archived?: boolean }) {
  const qs = new URLSearchParams();
  if (params?.target_date) qs.set("target_date", params.target_date);
  if (params?.include_archived) qs.set("include_archived", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return hodRequest<HodOverviewResponse>(`/api/v1/hod/overview${suffix}`);
}

export function createDepartment(body: { code: string; name: string; description: string }) {
  return hodRequest(`/api/v1/hod/departments`, { method: "POST", body: JSON.stringify(body) });
}

export function updateDepartment(
  id: number,
  body: { name?: string; description?: string; is_active?: boolean }
) {
  return hodRequest(`/api/v1/hod/departments/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function getDepartmentImpact(id: number) {
  return hodRequest<DepartmentImpact>(`/api/v1/hod/departments/${id}/impact`);
}

export function archiveDepartment(id: number) {
  return hodRequest<{ message: string }>(`/api/v1/hod/departments/${id}?confirm_twice=true`, {
    method: "DELETE",
  });
}

export function listZis(params?: { department_id?: number; search?: string; page?: number; page_size?: number }) {
  const qs = new URLSearchParams();
  if (params?.department_id) qs.set("department_id", String(params.department_id));
  if (params?.search) qs.set("search", params.search);
  qs.set("page", String(params?.page ?? 1));
  qs.set("page_size", String(params?.page_size ?? 10));
  return hodRequest<Paginated<ZiItem>>(`/api/v1/hod/zis?${qs.toString()}`);
}

export function createZi(body: {
  zi_code: string;
  full_name: string;
  department_id: number;
  zone_name?: string;
  contact_number?: string;
  login_id: string;
  password: string;
}) {
  return hodRequest(`/api/v1/hod/zis`, { method: "POST", body: JSON.stringify(body) });
}

export function updateZi(
  id: number,
  body: {
    full_name?: string;
    zone_name?: string;
    contact_number?: string;
    is_active?: boolean;
    login_id?: string;
    password?: string;
  }
) {
  return hodRequest(`/api/v1/hod/zis/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function listGis(params?: {
  department_id?: number;
  zi_id?: number;
  search?: string;
  page?: number;
  page_size?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.department_id) qs.set("department_id", String(params.department_id));
  if (params?.zi_id) qs.set("zi_id", String(params.zi_id));
  if (params?.search) qs.set("search", params.search);
  qs.set("page", String(params?.page ?? 1));
  qs.set("page_size", String(params?.page_size ?? 10));
  return hodRequest<Paginated<GiItem>>(`/api/v1/hod/gis?${qs.toString()}`);
}

export function createGi(body: {
  gi_code: string;
  full_name: string;
  department_id: number;
  zi_id?: number | null;
  contact_number?: string;
  login_id: string;
  password: string;
}) {
  return hodRequest(`/api/v1/hod/gis`, { method: "POST", body: JSON.stringify(body) });
}

export function updateGi(
  id: number,
  body: {
    full_name?: string;
    zi_id?: number | null;
    contact_number?: string;
    is_active?: boolean;
    login_id?: string;
    password?: string;
  }
) {
  return hodRequest(`/api/v1/hod/gis/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function listPoints(params?: { department_id?: number; search?: string; page?: number; page_size?: number }) {
  const qs = new URLSearchParams();
  if (params?.department_id) qs.set("department_id", String(params.department_id));
  if (params?.search) qs.set("search", params.search);
  qs.set("page", String(params?.page ?? 1));
  qs.set("page_size", String(params?.page_size ?? 15));
  return hodRequest<Paginated<PointItem>>(`/api/v1/hod/points?${qs.toString()}`);
}

export function createPoint(body: {
  department_id: number;
  point_code: string;
  point_name: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  zi_id?: number | null;
  gi_id?: number | null;
}) {
  return hodRequest(`/api/v1/hod/points`, { method: "POST", body: JSON.stringify(body) });
}

export function updatePoint(
  id: number,
  body: {
    point_name?: string;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
    is_active?: boolean;
  }
) {
  return hodRequest(`/api/v1/hod/points/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function reassignAllocation(body: { point_id: number; zi_id: number; gi_id: number }) {
  return hodRequest<{ message: string }>(`/api/v1/hod/allocations`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function listEmployeesOverview(params?: {
  department_id?: number;
  search?: string;
  page?: number;
  page_size?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.department_id) qs.set("department_id", String(params.department_id));
  if (params?.search) qs.set("search", params.search);
  qs.set("page", String(params?.page ?? 1));
  qs.set("page_size", String(params?.page_size ?? 15));
  return hodRequest<Paginated<EmployeeSummaryItem>>(`/api/v1/hod/employees?${qs.toString()}`);
}

export function listAttendanceOverview(params?: {
  target_date?: string;
  status_filter?: string;
  department_id?: number;
  search?: string;
  page?: number;
  page_size?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.target_date) qs.set("target_date", params.target_date);
  if (params?.status_filter && params.status_filter !== "all")
    qs.set("status_filter", params.status_filter);
  if (params?.department_id) qs.set("department_id", String(params.department_id));
  if (params?.search) qs.set("search", params.search);
  qs.set("page", String(params?.page ?? 1));
  qs.set("page_size", String(params?.page_size ?? 15));
  return hodRequest<Paginated<AttendanceSummaryItem>>(`/api/v1/hod/attendance?${qs.toString()}`);
}

export function seedTestData() {
  return hodRequest<{ message: string; counts: Record<string, number> }>(
    `/api/v1/hod/seed-test-data`,
    { method: "POST" }
  );
}
