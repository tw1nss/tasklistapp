import { z } from "zod";
import {
  SCHEDULE_TYPES,
  TASK_PRIORITIES,
  USER_ROLES,
} from "@/lib/constants";

export const PrioritySchema = z.enum(TASK_PRIORITIES);
export const RoleSchema = z.enum(USER_ROLES);
export const ScheduleTypeSchema = z.enum(SCHEDULE_TYPES);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const UuidSchema = z
  .string()
  .regex(UUID_REGEX, "Format ID (UUID) tidak valid.");

export const ChecklistLabelArraySchema = z
  .array(z.string().trim().min(1, "Item checklist tidak boleh kosong.").max(200))
  .max(50, "Maksimal 50 item sub-checklist.");

export const TaskChecklistInputItemSchema = z.union([
  z.string().trim().min(1).max(200).transform((label) => ({ label })),
  z.object({
    id: UuidSchema.optional(),
    label: z.string().trim().min(1, "Label checklist wajib diisi.").max(200),
  }),
]);

// --- Divisions ---
export const DivisionInputSchema = z.object({
  name: z
    .string({ required_error: "Nama divisi wajib diisi." })
    .trim()
    .min(2, "Nama divisi minimal 2 karakter.")
    .max(100, "Nama divisi maksimal 100 karakter."),
});

// --- Users ---
const USERNAME_REGEX = /^[a-z0-9._-]{3,50}$/;

export const CreateUserSchema = z.object({
  name: z
    .string({ required_error: "Nama lengkap wajib diisi." })
    .trim()
    .min(2, "Nama lengkap minimal 2 karakter.")
    .max(100, "Nama lengkap maksimal 100 karakter."),
  username: z
    .string({ required_error: "Username wajib diisi." })
    .trim()
    .transform((v) => v.toLowerCase())
    .refine(
      (v) => USERNAME_REGEX.test(v),
      "Username harus 3-50 karakter dan hanya boleh huruf kecil, angka, titik (.), garis bawah (_), atau strip (-)."
    ),
  password: z
    .string({ required_error: "Password wajib diisi." })
    .min(6, "Password minimal 6 karakter.")
    .max(128, "Password maksimal 128 karakter."),
  role: RoleSchema,
  divisionId: UuidSchema,
  divisiAkses: z
    .union([z.literal("ALL"), UuidSchema, z.literal(""), z.null()])
    .optional(),
});

export const UpdateUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama lengkap minimal 2 karakter.")
    .max(100, "Nama lengkap maksimal 100 karakter.")
    .optional(),
  role: RoleSchema.optional(),
  divisionId: UuidSchema.optional(),
  divisiAkses: z
    .union([z.literal("ALL"), UuidSchema, z.literal(""), z.null()])
    .optional(),
  isActive: z.boolean().optional(),
});

export const ResetPasswordSchema = z.object({
  newPassword: z
    .string({ required_error: "Password baru wajib diisi." })
    .min(6, "Password baru minimal 6 karakter.")
    .max(128, "Password baru maksimal 128 karakter."),
});

// --- Tasks (Ad-Hoc) ---
const ValidDateStringSchema = z
  .string({ required_error: "Deadline wajib diisi." })
  .refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    "Format tanggal/jam deadline tidak valid."
  );

export const CreateTaskSchema = z.object({
  title: z
    .string({ required_error: "Judul tugas wajib diisi." })
    .trim()
    .min(2, "Judul tugas minimal 2 karakter.")
    .max(200, "Judul tugas maksimal 200 karakter."),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter.")
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  divisionId: UuidSchema,
  assignedTo: UuidSchema,
  priority: PrioritySchema.default("MEDIUM"),
  dueAt: ValidDateStringSchema,
  checklists: z
    .array(TaskChecklistInputItemSchema)
    .max(50, "Maksimal 50 item sub-checklist.")
    .optional()
    .default([]),
});

export const UpdateTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Judul tugas minimal 2 karakter.")
    .max(200, "Judul tugas maksimal 200 karakter.")
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter.")
    .nullable()
    .optional(),
  divisionId: UuidSchema.optional(),
  assignedTo: UuidSchema.optional(),
  priority: PrioritySchema.optional(),
  dueAt: ValidDateStringSchema.optional(),
  checklists: z
    .array(TaskChecklistInputItemSchema)
    .max(50, "Maksimal 50 item sub-checklist.")
    .optional(),
});

// --- Task Templates ---
export const CreateTemplateSchema = z.object({
  title: z
    .string({ required_error: "Judul template wajib diisi." })
    .trim()
    .min(2, "Judul template minimal 2 karakter.")
    .max(200, "Judul template maksimal 200 karakter."),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter.")
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  divisionId: UuidSchema,
  defaultPriority: PrioritySchema.default("MEDIUM"),
  scheduleType: ScheduleTypeSchema,
  checklistItems: ChecklistLabelArraySchema.optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export const UpdateTemplateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Judul template minimal 2 karakter.")
    .max(200, "Judul template maksimal 200 karakter.")
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter.")
    .nullable()
    .optional(),
  divisionId: UuidSchema.optional(),
  defaultPriority: PrioritySchema.optional(),
  scheduleType: ScheduleTypeSchema.optional(),
  checklistItems: ChecklistLabelArraySchema.optional(),
  isActive: z.boolean().optional(),
});

export const GenerateTemplatesSchema = z.object({
  divisionId: z.union([z.literal("ALL"), UuidSchema]).optional(),
  scheduleType: z.union([z.literal("ALL"), ScheduleTypeSchema]).optional(),
});

// --- Staff Execution (Fase 3) ---
export const ToggleChecklistSchema = z.object({
  checklistId: UuidSchema,
  isChecked: z.boolean({
    required_error: "Status centang checklist wajib boolean.",
  }),
});

export const StaffTargetStatusSchema = z.enum([
  "IN_PROGRESS",
  "BLOCKED",
  "WAITING_REVIEW",
]);

export const StaffStatusUpdateSchema = z
  .object({
    status: z.string({ required_error: "Status tujuan wajib diisi." }),
    staffNotes: z
      .string()
      .trim()
      .max(2000, "Catatan maksimal 2000 karakter.")
      .optional()
      .default(""),
  });

export const HandoverTaskSchema = z.object({
  targetUserId: UuidSchema,
  handoverNotes: z
    .string({ required_error: "Catatan serah terima wajib diisi." })
    .trim()
    .min(3, "Catatan serah terima wajib diisi minimal 3 karakter.")
    .max(2000, "Catatan serah terima maksimal 2000 karakter."),
});

// --- Helpers ---
export function getZodErrorMessage(
  error: z.ZodError,
  fallback = "Input tidak valid."
): string {
  return error.issues[0]?.message || fallback;
}

export function parseChecklistJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = ChecklistLabelArraySchema.safeParse(parsed);
    return validated.success ? validated.data : [];
  } catch {
    return [];
  }
}
