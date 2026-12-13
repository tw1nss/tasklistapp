export const SESSION_COOKIE_NAME = "tasklist_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

/**
 * Role aktif yang dapat dipilih: SPV, LEADER (keduanya berhak akses admin), dan STAFF.
 * LEADER_SPV dipertahankan sebagai alias kompatibilitas akun lama di database.
 */
export const SELECTABLE_USER_ROLES = ["SPV", "LEADER", "STAFF"] as const;
export const ADMIN_USER_ROLES = ["SPV", "LEADER", "LEADER_SPV"] as const;
export const USER_ROLES = ["SPV", "LEADER", "STAFF", "LEADER_SPV"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export function isAdminRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return (ADMIN_USER_ROLES as readonly string[]).includes(role);
}

export function formatRoleLabel(role: string): string {
  switch (role) {
    case "SPV":
    case "LEADER_SPV":
      return "SPV";
    case "LEADER":
      return "Leader";
    case "STAFF":
      return "Staff";
    default:
      return role;
  }
}

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = [
  "PENDING",
  "IN_PROGRESS",
  "BLOCKED",
  "WAITING_REVIEW",
  "REVISION",
  "APPROVED",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const SCHEDULE_TYPES = [
  "DAILY",
  "SHIFT_1",
  "SHIFT_2",
  "WEEKLY",
] as const;
export type ScheduleType = (typeof SCHEDULE_TYPES)[number];

export const AUDIT_ACTIONS = [
  "CREATED",
  "EDITED",
  "STATUS_CHANGED",
  "HANDOVER",
  "APPROVED",
  "REVISED",
  "DELETED",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const MAX_PROOF_PHOTOS_PER_TASK = 5;
export const MAX_DCC_ITEMS_PER_BATCH = 200;

export const TASK_TYPES = ["GENERAL", "DCC"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export interface SessionPayload {
  userId: string;
  username: string;
  name: string;
  role: UserRole;
  divisionId: string;
  divisionName: string;
  divisiAkses: string | null;
}
