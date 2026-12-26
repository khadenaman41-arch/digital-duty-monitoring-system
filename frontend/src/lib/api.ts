import type {
  AuthResponse,
  HealthResponse,
  MessageResponse,
  RoleAccessResponse,
  SetupStatusResponse,
  UserPublic,
  UserRole,
} from "@/types/api";

// Same-origin proxy configured in next.config.ts ensures httpOnly SameSite=Lax cookies work reliably.
export const API_BASE_URL = "";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "detail" in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed with HTTP ${response.status}`;
    throw new ApiError(detail, response.status);
  }
  return data as T;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/health`, {
    method: "GET",
    cache: "no-store",
    credentials: "include",
    signal,
  });
  const payload = (await response.json()) as HealthResponse;
  if (!response.ok && payload.status !== "degraded") {
    throw new ApiError(`Health check failed with HTTP ${response.status}`, response.status);
  }
  return payload;
}

export function fetchSetupStatus(signal?: AbortSignal): Promise<SetupStatusResponse> {
  return apiRequest<SetupStatusResponse>("/api/v1/auth/setup-status", { method: "GET", signal });
}

export function setupInitialHod(body: {
  login_id: string;
  full_name: string;
  password: string;
  contact_number?: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>("/api/v1/auth/setup-hod", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function loginWithCredentials(body: {
  login_id: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function logoutSession(): Promise<MessageResponse> {
  return apiRequest<MessageResponse>("/api/v1/auth/logout", { method: "POST" });
}

export function fetchCurrentUser(signal?: AbortSignal): Promise<UserPublic> {
  return apiRequest<UserPublic>("/api/v1/auth/me", { method: "GET", signal });
}

export function verifyRoleAccess(role: UserRole, signal?: AbortSignal): Promise<RoleAccessResponse> {
  return apiRequest<RoleAccessResponse>(`/api/v1/auth/access/${role}`, { method: "GET", signal });
}

export function changeOwnPassword(body: {
  current_password: string;
  new_password: string;
}): Promise<MessageResponse> {
  return apiRequest<MessageResponse>("/api/v1/auth/change-password", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface ProjectBranding {
  project_name: string;
  project_subtitle: string;
  tagline: string;
}

export function fetchProjectBranding(signal?: AbortSignal): Promise<ProjectBranding> {
  return apiRequest<ProjectBranding>("/api/v1/settings/branding", { method: "GET", signal });
}

export function updateProjectBranding(body: ProjectBranding): Promise<ProjectBranding> {
  return apiRequest<ProjectBranding>("/api/v1/settings/branding", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
