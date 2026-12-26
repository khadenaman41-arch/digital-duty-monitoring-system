import { ApiError } from "@/lib/api";
import type { Paginated } from "@/lib/hod-api";

export interface ZiOverviewResponse {
  zi_code: string;
  zi_name: string;
  zone_name: string;
  department_name: string;
  target_date: string;
  summary: {
    total_assigned_gis: number;
    total_assigned_points: number;
    total_employees: number;
    present_today: number;
    absent_today: number;
    half_day_today: number;
  };
}

export interface ZiGiItem {
  id: number;
  gi_code: string;
  full_name: string;
  contact_number?: string | null;
  login_id?: string | null;
  is_active: boolean;
  assigned_points: string[];
  employee_count: number;
  present_today: number;
  absent_today: number;
  half_day_today: number;
}

export interface ZiPointItem {
  id: number;
  point_code: string;
  point_name: string;
  address: string;
  gi_name?: string | null;
  employee_count: number;
  is_active: boolean;
}

export interface ZiEmployeeItem {
  id: number;
  employee_id: string;
  full_name: string;
  contact_number: string;
  alternate_contact_number?: string | null;
  designation: string;
  gi_name?: string | null;
  point_code?: string | null;
  face_registration_status: string;
  is_active: boolean;
}

export interface ZiAttendanceItem {
  id: number;
  employee_code: string;
  employee_name: string;
  point_code?: string | null;
  gi_name?: string | null;
  attendance_date: string;
  status: string;
  face_verified: boolean;
  marked_at: string;
}

export interface ZiAlertItem {
  id: number;
  title: string;
  description: string;
  priority: string;
  status: string;
  point_code?: string | null;
  created_at: string;
}

export interface ZiReportItem {
  id: number;
  title: string;
  report_type: string;
  period_start: string;
  period_end: string;
  file_format: string;
  created_at: string;
}

async function ziRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export const getZiOverview = () => ziRequest<ZiOverviewResponse>("/api/v1/zi/overview");

export const listZiGis = (params?: { search?: string; page?: number; page_size?: number }) => {
  const qs = new URLSearchParams({
    page: String(params?.page ?? 1),
    page_size: String(params?.page_size ?? 10),
  });
  if (params?.search) qs.set("search", params.search);
  return ziRequest<Paginated<ZiGiItem>>(`/api/v1/zi/gis?${qs.toString()}`);
};

export const createZiGi = (body: {
  gi_code: string;
  full_name: string;
  contact_number?: string;
  login_id: string;
  password: string;
}) => ziRequest(`/api/v1/zi/gis`, { method: "POST", body: JSON.stringify(body) });

export const updateZiGi = (
  giId: number,
  body: {
    full_name?: string;
    contact_number?: string;
    is_active?: boolean;
    login_id?: string;
    password?: string;
  }
) => ziRequest(`/api/v1/zi/gis/${giId}`, { method: "PATCH", body: JSON.stringify(body) });

export const listZiPoints = (params?: { search?: string; page?: number; page_size?: number }) => {
  const qs = new URLSearchParams({
    page: String(params?.page ?? 1),
    page_size: String(params?.page_size ?? 15),
  });
  if (params?.search) qs.set("search", params.search);
  return ziRequest<Paginated<ZiPointItem>>(`/api/v1/zi/points?${qs.toString()}`);
};

export const listZiEmployees = (params?: { search?: string; page?: number; page_size?: number }) => {
  const qs = new URLSearchParams({
    page: String(params?.page ?? 1),
    page_size: String(params?.page_size ?? 15),
  });
  if (params?.search) qs.set("search", params.search);
  return ziRequest<Paginated<ZiEmployeeItem>>(`/api/v1/zi/employees?${qs.toString()}`);
};

export const updateZiEmployee = (
  employeePk: number,
  body: { contact_number?: string; alternate_contact_number?: string; designation?: string }
) => ziRequest<{ message: string }>(`/api/v1/zi/employees/${employeePk}`, { method: "PATCH", body: JSON.stringify(body) });

export const listZiAttendance = (params?: {
  target_date?: string;
  status_filter?: string;
  search?: string;
  page?: number;
  page_size?: number;
}) => {
  const qs = new URLSearchParams({
    page: String(params?.page ?? 1),
    page_size: String(params?.page_size ?? 15),
  });
  if (params?.target_date) qs.set("target_date", params.target_date);
  if (params?.status_filter && params.status_filter !== "all") qs.set("status_filter", params.status_filter);
  if (params?.search) qs.set("search", params.search);
  return ziRequest<Paginated<ZiAttendanceItem>>(`/api/v1/zi/attendance?${qs.toString()}`);
};

export const listZiAlerts = () => ziRequest<ZiAlertItem[]>("/api/v1/zi/alerts");

export const updateZiAlertStatus = (alertId: number, status: string, resolution_note = "") =>
  ziRequest<{ message: string }>(`/api/v1/zi/alerts/${alertId}`, {
    method: "PATCH",
    body: JSON.stringify({ status, resolution_note }),
  });

export const listZiReports = () => ziRequest<ZiReportItem[]>("/api/v1/zi/reports");

export const submitZiReport = (body: {
  title: string;
  report_type: string;
  period_start: string;
  period_end: string;
  file_format: "pdf" | "xlsx";
}) => ziRequest("/api/v1/zi/reports", { method: "POST", body: JSON.stringify(body) });
