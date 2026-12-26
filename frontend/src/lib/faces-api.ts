import { ApiError } from "@/lib/api";

export interface FaceStatusResponse {
  employee_pk: number;
  employee_id: string;
  face_registration_status: string;
  active_samples: number;
  consent_recorded_at?: string | null;
  encryption_version?: string | null;
  model_name?: string | null;
}

export interface FaceRegisterResponse {
  employee_pk: number;
  employee_id: string;
  samples_saved: number;
  face_registration_status: string;
  quality_scores: number[];
  message: string;
}

export interface LiveFaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  frame_w: number;
  frame_h: number;
}

export interface LiveTicketResponse {
  ticket: string;
  expires_at: number;
  ws_path: string;
  challenge_direction: "left" | "right";
  target_samples?: number | null;
}

export interface LiveRegisterMessage {
  state: "info" | "warn" | "ok" | "error";
  phase?: string;
  box?: LiveFaceBox | null;
  quality_score?: number;
  message?: string;
  error?: string;
  samples_collected?: number;
  target_samples?: number;
  pose_counts?: { left: number; center: number; right: number };
  quality_scores?: number[];
  challenge_direction?: "left" | "right";
  done?: boolean;
}

export interface LiveAttendanceMessage {
  state: "info" | "warn" | "ok" | "error";
  phase?: string;
  box?: LiveFaceBox | null;
  message?: string;
  error?: string;
  match_votes?: number;
  required_votes?: number;
  similarity_score?: number | null;
  challenge_direction?: "left" | "right";
  attendance_id?: number;
  attendance_status?: "present" | "half_day";
  done?: boolean;
}

export function buildFaceWsUrl(wsPath: string, ticket: string): string {
  const configured = process.env.NEXT_PUBLIC_WS_BASE_URL?.replace(/\/+$/, "");
  let base: string;
  if (configured) {
    base = configured;
  } else if (typeof window !== "undefined") {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.hostname || "127.0.0.1";
    base = `${protocol}//${host}:8000`;
  } else {
    base = "ws://127.0.0.1:8000";
  }
  return `${base}${wsPath}?ticket=${encodeURIComponent(ticket)}`;
}

async function faceRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export const getFaceStatus = (employeePk: number) =>
  faceRequest<FaceStatusResponse>(`/api/v1/faces/status/${employeePk}`);

export const registerEmployeeFaces = (body: {
  employee_pk: number;
  consent_confirmed: boolean;
  confirm_reregister: boolean;
  images_base64: string[];
}) =>
  faceRequest<FaceRegisterResponse>("/api/v1/faces/register", {
    method: "POST",
    body: JSON.stringify(body),
  });

export const createFaceRegisterTicket = (body: {
  employee_pk: number;
  consent_confirmed: boolean;
  confirm_reregister: boolean;
}) =>
  faceRequest<LiveTicketResponse>("/api/v1/faces/live-ticket", {
    method: "POST",
    body: JSON.stringify(body),
  });

export const createAttendanceLiveTicket = (body: {
  employee_pk: number;
  status: "present" | "half_day";
}) =>
  faceRequest<LiveTicketResponse>("/api/v1/attendance/live-ticket", {
    method: "POST",
    body: JSON.stringify(body),
  });

export const revokeEmployeeFaces = (employeePk: number) =>
  faceRequest<{ message: string }>(`/api/v1/faces/${employeePk}`, { method: "DELETE" });
