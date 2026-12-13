export const SESSION_COOKIE_NAME = "tasklist_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

export const USER_ROLES = ["LEADER_SPV", "STAFF"] as const;
export type UserRole = (typeof USER_ROLES)[number];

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

export interface SessionPayload {
  userId: string;
  username: string;
  name: string;
  role: UserRole;
  divisionId: string;
  divisionName: string;
  divisiAkses: string | null;
}

