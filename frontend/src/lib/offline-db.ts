/**
 * NEXORA IndexedDB Offline Attendance Queue (Part 16).
 *
 * SECURITY:
 *   - Every queued item is scoped to `owner_user_id` so one user cannot sync another user's queue.
 *   - Never stores passwords, JWT tokens, or raw biometric embeddings.
 *   - `present`/`half_day` items store captured frames explicitly as unverified until
 *     server-side SFace + liveness verification succeeds on sync.
 */

export type OfflineAttendanceStatus = "absent" | "present" | "half_day";
export type OfflineSyncState =
  | "pending"
  | "synced"
  | "duplicate_ignored"
  | "conflict"
  | "rejected"
  | "unauthorized";

export interface OfflineQueueRecord {
  idempotency_key: string;
  owner_user_id: number;
  employee_pk: number;
  employee_code: string;
  employee_name: string;
  attendance_date: string;
  status: OfflineAttendanceStatus;
  reason: string;
  challenge_direction?: "any" | "left" | "right";
  images_base64?: string[];
  /** Always false locally until server-side verification succeeds. */
  face_verified_server: boolean;
  sync_state: OfflineSyncState;
  last_message: string;
  queued_at: string;
  synced_at?: string;
}

export interface CachedEmployeeSnapshot {
  owner_user_id: number;
  employees: Array<{
    id: number;
    employee_id: string;
    full_name: string;
    face_registration_status: string;
  }>;
  cached_at: string;
}

const DB_NAME = "nexora_offline_db";
const DB_VERSION = 1;
const STORE_QUEUE = "attendance_queue";
const STORE_CACHE = "gi_employee_cache";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB is not supported in this browser."));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        const store = db.createObjectStore(STORE_QUEUE, { keyPath: "idempotency_key" });
        store.createIndex("by_owner", "owner_user_id", { unique: false });
        store.createIndex("by_state", "sync_state", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: "owner_user_id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB."));
  });
}

export function generateIdempotencyKey(employeeCode: string, attendanceDate: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `off-${employeeCode}-${attendanceDate}-${rand}`.slice(0, 128);
}

export async function enqueueOfflineAttendance(record: OfflineQueueRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    tx.objectStore(STORE_QUEUE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Failed to save offline record."));
    };
  });
}

export async function listOfflineQueue(ownerUserId: number): Promise<OfflineQueueRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readonly");
    const index = tx.objectStore(STORE_QUEUE).index("by_owner");
    const req = index.getAll(ownerUserId);
    req.onsuccess = () => {
      db.close();
      const rows = (req.result as OfflineQueueRecord[]) || [];
      rows.sort((a, b) => b.queued_at.localeCompare(a.queued_at));
      resolve(rows);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error("Failed to read offline queue."));
    };
  });
}

export async function updateQueueRecord(record: OfflineQueueRecord): Promise<void> {
  return enqueueOfflineAttendance(record);
}

export async function deleteQueueRecord(idempotencyKey: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    tx.objectStore(STORE_QUEUE).delete(idempotencyKey);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Failed to delete offline record."));
    };
  });
}

export async function saveGiEmployeeCache(snapshot: CachedEmployeeSnapshot): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CACHE, "readwrite");
    tx.objectStore(STORE_CACHE).put(snapshot);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Failed to cache employee list."));
    };
  });
}

export async function getGiEmployeeCache(
  ownerUserId: number
): Promise<CachedEmployeeSnapshot | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CACHE, "readonly");
    const req = tx.objectStore(STORE_CACHE).get(ownerUserId);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as CachedEmployeeSnapshot) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error("Failed to read cached employee list."));
    };
  });
}
