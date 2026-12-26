export interface DatabaseStatus {
  connected: boolean;
  dialect: string;
  error_type?: string | null;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  database: DatabaseStatus;
}

export type UserRole = "hod" | "zi" | "gi";

export interface SetupStatusResponse {
  needs_setup: boolean;
}

export interface UserPublic {
  id: number;
  login_id: string;
  full_name: string;
  role: UserRole;
  contact_number?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  dashboard_path: string;
}

export interface AuthResponse {
  user: UserPublic;
  redirect_to: string;
  expires_at: number;
}

export interface RoleAccessResponse {
  authorized: boolean;
  role: UserRole;
  login_id: string;
  message: string;
}

export interface MessageResponse {
  message: string;
}
