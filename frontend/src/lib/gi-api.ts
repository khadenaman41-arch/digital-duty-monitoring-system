import { ApiError } from "@/lib/api";
import type { Paginated } from "@/lib/hod-api";

export interface GiOverviewResponse {
  gi_code: string;
  gi_name: string;
  department_name: string;
  zi_name?: string | null;
  target_date: string;
  summary: {
    total_employees: number;
    present_today: number;
    absent_today: number;
    half_day_today: number;
    assigned_point_code: string;
    assigned_point_name: string;
  };
}

export interface GiEmployeeItem {
  id: number;
  employee_id: string;
  full_name: string;
  contact_number: string;
  alternate_contact_number?: string | null;
  designation: string;
  point_code?: string | null;
  face_registration_status: string;
  is_active: boolean;
  today_status?: string | null;
}

export interface GiAttendanceItem {
  id: number;
  employee_code: string;
  employee_name: string;
  point_code?: string | null;
  attendance_date: string;
  status: string;
  face_verified: boolean;
  marked_at: string;
}

export interface GiAlertItem {
  id: number;
  title: string;
  description: string;
  priority: string;
  status: string;
  point_code?: string | null;
  created_at: string;
}

export interface GiReportItem {
  id: number;
  title: string;
  report_type: string;
  period_start: string;
  period_end: string;
  file_format: string;
  created_at: string;
}

async function giRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export const getGiOverview = () => giRequest<GiOverviewResponse>("/api/v1/gi/overview");

export const listGiEmployees = (params?: { search?: string; page?: number; page_size?: number }) => {
  const qs = new URLSearchParams({
    page: String(params?.page ?? 1),
    page_size: String(params?.page_size ?? 15),
  });
  if (params?.search) qs.set("search", params.search);
  return giRequest<Paginated<GiEmployeeItem>>(`/api/v1/gi/employees?${qs.toString()}`);
};

export const createGiEmployee = (body: {
  employee_id: string;
  full_name: string;
  contact_number: string;
  alternate_contact_number?: string;
  designation?: string;
  joining_date?: string;
}) => giRequest("/api/v1/gi/employees", { method: "POST", body: JSON.stringify(body) });

export const updateGiEmployee = (
  employeePk: number,
  body: { full_name?: string; contact_number?: string; alternate_contact_number?: string; designation?: string }
) => giRequest<{ message: string }>(`/api/v1/gi/employees/${employeePk}`, { method: "PATCH", body: JSON.stringify(body) });

export const markEmployeeAbsent = (body: { employee_pk: number; attendance_date?: string; reason?: string }) =>
  giRequest(`/api/v1/gi/attendance/absent`, { method: "POST", body: JSON.stringify(body) });

export const listGiAttendance = (params?: {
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
  return giRequest<Paginated<GiAttendanceItem>>(`/api/v1/gi/attendance?${qs.toString()}`);
};

export const listGiAlerts = () => giRequest<GiAlertItem[]>("/api/v1/gi/alerts");

export const createGiAlert = (body: {
  title: string;
  description: string;
  priority: "low" | "medium" | "high" | "critical";
}) => giRequest("/api/v1/gi/alerts", { method: "POST", body: JSON.stringify(body) });

export const listGiReports = () => giRequest<GiReportItem[]>("/api/v1/gi/reports");

export const submitGiReport = (body: {
  title: string;
  report_type: string;
  period_start: string;
  period_end: string;
  file_format: "pdf" | "xlsx";
}) => giRequest("/api/v1/gi/reports", { method: "POST", body: JSON.stringify(body) });
