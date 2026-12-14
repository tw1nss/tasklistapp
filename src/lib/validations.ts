import { z } from "zod";
import {
  AUDIT_ACTIONS,
  SCHEDULE_TYPES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  USER_ROLES,
} from "@/lib/constants";
import { extractChartId } from "@/lib/superset-chart";

export const userRoleSchema = z.enum(USER_ROLES);
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export const taskStatusSchema = z.enum(TASK_STATUSES);
export const scheduleTypeSchema = z.enum(SCHEDULE_TYPES);
export const auditActionSchema = z.enum(AUDIT_ACTIONS);

export const loginSchema = z.object({
  username: z
    .string({ required_error: "Username wajib diisi" })
    .trim()
    .min(1, "Username wajib diisi")
    .max(64, "Username terlalu panjang"),
  password: z
    .string({ required_error: "Password wajib diisi" })
    .min(1, "Password wajib diisi")
    .max(128, "Password terlalu panjang"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const checklistArraySchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, "Item checklist tidak boleh kosong")
      .max(200, "Item checklist maksimal 200 karakter")
  )
  .max(50, "Maksimal 50 item checklist");

export const createDivisionSchema = z.object({
  name: z
    .string({ required_error: "Nama divisi wajib diisi" })
    .trim()
    .min(2, "Nama divisi minimal 2 karakter")
    .max(100, "Nama divisi maksimal 100 karakter"),
});

export const updateDivisionSchema = createDivisionSchema;

export const createUserSchema = z
  .object({
    name: z
      .string({ required_error: "Nama lengkap wajib diisi" })
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter")
      .max(100, "Nama lengkap maksimal 100 karakter"),
    username: z
      .string({ required_error: "Username wajib diisi" })
      .trim()
      .min(3, "Username minimal 3 karakter")
      .max(50, "Username maksimal 50 karakter")
      .regex(
        /^[a-zA-Z0-9._-]+$/,
        "Username hanya boleh mengandung huruf, angka, titik, garis bawah, atau tanda hubung"
      ),
    password: z
      .string({ required_error: "Password wajib diisi" })
      .min(8, "Password minimal 8 karakter")
      .max(128, "Password maksimal 128 karakter"),
    role: userRoleSchema,
    divisionId: z.string().trim().optional().nullable(),
    divisiAkses: z.string().trim().nullable().optional(),
    isActive: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.role === "STAFF" && (!data.divisionId || !data.divisionId.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["divisionId"],
        message: "Divisi wajib dipilih untuk role Staff",
      });
    }
  });

export const updateUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama lengkap minimal 2 karakter")
    .max(100, "Nama lengkap maksimal 100 karakter")
    .optional(),
  role: userRoleSchema.optional(),
  divisionId: z.string().trim().min(1, "Divisi wajib dipilih").optional(),
  divisiAkses: z.string().trim().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const resetPasswordSchema = z.object({
  newPassword: z
    .string({ required_error: "Password baru wajib diisi" })
    .min(8, "Password baru minimal 8 karakter")
    .max(128, "Password baru maksimal 128 karakter"),
});

export const createTaskSchema = z.object({
  title: z
    .string({ required_error: "Judul tugas wajib diisi" })
    .trim()
    .min(2, "Judul tugas minimal 2 karakter")
    .max(200, "Judul tugas maksimal 200 karakter"),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter")
    .nullable()
    .optional(),
  divisionId: z
    .string({ required_error: "Divisi wajib dipilih" })
    .trim()
    .min(1, "Divisi wajib dipilih"),
  assignedTo: z
    .string({ required_error: "PIC wajib dipilih" })
    .trim()
    .min(1, "PIC wajib dipilih"),
  priority: taskPrioritySchema,
  dueAt: z
    .string({ required_error: "Deadline wajib diisi" })
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Format deadline tidak valid",
    }),
  checklistItems: checklistArraySchema.optional().default([]),
});

export const updateTaskChecklistItemSchema = z.object({
  id: z.string().trim().optional(),
  label: z
    .string()
    .trim()
    .min(1, "Item checklist tidak boleh kosong")
    .max(200, "Item checklist maksimal 200 karakter"),
  isChecked: z.boolean().optional().default(false),
});

export const updateTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Judul tugas minimal 2 karakter")
    .max(200, "Judul tugas maksimal 200 karakter")
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter")
    .nullable()
    .optional(),
  divisionId: z.string().trim().min(1, "Divisi wajib dipilih").optional(),
  assignedTo: z.string().trim().min(1, "PIC wajib dipilih").optional(),
  priority: taskPrioritySchema.optional(),
  dueAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Format deadline tidak valid",
    })
    .optional(),
  checklistItems: z
    .array(updateTaskChecklistItemSchema)
    .max(50, "Maksimal 50 item checklist")
    .optional(),
});

export const createTemplateSchema = z.object({
  title: z
    .string({ required_error: "Judul template wajib diisi" })
    .trim()
    .min(2, "Judul template minimal 2 karakter")
    .max(200, "Judul template maksimal 200 karakter"),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter")
    .nullable()
    .optional(),
  divisionId: z
    .string({ required_error: "Divisi wajib dipilih" })
    .trim()
    .min(1, "Divisi wajib dipilih"),
  defaultPriority: taskPrioritySchema,
  scheduleType: scheduleTypeSchema,
  checklistItems: checklistArraySchema.optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export const updateTemplateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Judul template minimal 2 karakter")
    .max(200, "Judul template maksimal 200 karakter")
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, "Deskripsi maksimal 2000 karakter")
    .nullable()
    .optional(),
  divisionId: z.string().trim().min(1, "Divisi wajib dipilih").optional(),
  defaultPriority: taskPrioritySchema.optional(),
  scheduleType: scheduleTypeSchema.optional(),
  checklistItems: checklistArraySchema.optional(),
  isActive: z.boolean().optional(),
});

export const generateRoutineTasksSchema = z.object({
  divisionId: z.string().trim().optional(),
  assignedTo: z.string().trim().optional(),
  templateIds: z.array(z.string().trim().min(1)).optional(),
});

export function parseChecklistJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    const validated = checklistArraySchema.safeParse(parsed);
    return validated.success ? validated.data : [];
  } catch {
    return [];
  }
}

export const staffTaskActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("START"),
  }),
  z.object({
    action: z.literal("BLOCK"),
    staffNotes: z
      .string({ required_error: "Catatan kendala wajib diisi" })
      .trim()
      .min(3, "Catatan kendala minimal 3 karakter")
      .max(2000, "Catatan kendala maksimal 2000 karakter"),
  }),
  z.object({
    action: z.literal("TOGGLE_CHECKLIST"),
    checklistId: z
      .string({ required_error: "ID checklist wajib diisi" })
      .trim()
      .min(1, "ID checklist wajib diisi"),
    isChecked: z.boolean(),
  }),
  z.object({
    action: z.literal("SUBMIT_REVIEW"),
    staffNotes: z
      .string()
      .trim()
      .max(2000, "Catatan penyelesaian maksimal 2000 karakter")
      .nullable()
      .optional(),
  }),
]);

export const staffHandoverSchema = z.object({
  targetUserId: z
    .string({ required_error: "Rekan kerja tujuan handover wajib dipilih" })
    .trim()
    .min(1, "Rekan kerja tujuan handover wajib dipilih"),
  notes: z
    .string({ required_error: "Catatan serah terima wajib diisi" })
    .trim()
    .min(3, "Catatan serah terima minimal 3 karakter")
    .max(2000, "Catatan serah terima maksimal 2000 karakter"),
});

export const reviewTaskSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("APPROVE"),
    notes: z
      .string()
      .trim()
      .max(1000, "Catatan persetujuan maksimal 1000 karakter")
      .optional(),
  }),
  z.object({
    decision: z.literal("REVISION"),
    revisionNotes: z
      .string({ required_error: "Catatan revisi wajib diisi" })
      .trim()
      .min(3, "Catatan revisi minimal 3 karakter")
      .max(2000, "Catatan revisi maksimal 2000 karakter"),
  }),
]);

const optionalSupersetBaseUrlSchema = z
  .string()
  .trim()
  .max(500, "Base URL maksimal 500 karakter")
  .refine(
    (val) =>
      val === "" ||
      val.startsWith("http://") ||
      val.startsWith("https://"),
    { message: "Base URL Superset harus diawali http:// atau https://" }
  )
  .optional();

const optionalSupersetChartSchema = z
  .string()
  .trim()
  .max(2500, "Input Chart ID / URL maksimal 2500 karakter")
  .refine(
    (val) =>
      val === "" ||
      extractChartId(val) !== null ||
      val.startsWith("http://") ||
      val.startsWith("https://"),
    {
      message:
        "Masukkan angka Chart ID (mis. 27917) atau tempel URL Superset yang valid",
    }
  )
  .nullable()
  .optional();

export const updateSupersetConfigSchema = z.object({
  baseUrl: optionalSupersetBaseUrlSchema,
  cookieHeader: z.string().trim().max(16000, "Cookie terlalu panjang").optional(),
  csrfToken: z.string().trim().max(2000, "CSRF token terlalu panjang").nullable().optional(),
  stockOnhandChart: optionalSupersetChartSchema,
  slocMasterChart: optionalSupersetChartSchema,
  msltcChart: optionalSupersetChartSchema,
  rackMasterChart: optionalSupersetChartSchema,
  autoSyncEnabled: z.boolean().optional(),
  autoSyncIntervalMinutes: z
    .number()
    .int()
    .min(5, "Interval auto-sync minimal 5 menit")
    .max(1440, "Interval auto-sync maksimal 1440 menit")
    .optional(),
});

export const dccSyncRequestSchema = z.object({
  target: z
    .enum(["all", "stockOnhand", "slocMaster", "msltc", "rackMaster"])
    .optional()
    .default("all"),
});

export const dccFilterInputSchema = z.object({
  q: z.string().trim().optional(),
  locationName: z.string().trim().optional(),
  rackName: z.string().trim().optional(),
  zone: z.string().trim().optional(),
  l1CategoryName: z.string().trim().optional(),
  inventoryStatus: z.string().trim().optional(),
  qtyOp: z
    .enum(["", "eq", "gt", "gte", "lt", "lte", "between"])
    .optional(),
  qtyVal: z.union([z.number(), z.string()]).nullable().optional(),
  qtyMin: z.union([z.number(), z.string()]).nullable().optional(),
  qtyMax: z.union([z.number(), z.string()]).nullable().optional(),
  sloc: z.string().trim().optional(),
  msltc: z.string().trim().optional(),
});

export const createDccTasksSchema = z
  .object({
    source: z.enum(["selected", "filtered"]),
    stockOnhandIds: z.array(z.string().trim().min(1)).optional(),
    filters: dccFilterInputSchema.optional(),
    mode: z.enum(["SINGLE", "SPLIT_BY_RACK"]),
    divisionId: z
      .string({ required_error: "Divisi wajib dipilih" })
      .trim()
      .min(1, "Divisi wajib dipilih"),
    assignedTo: z.string().trim().optional(),
    assigneeIds: z.array(z.string().trim().min(1)).max(50).optional(),
    title: z.string().trim().max(180).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    priority: taskPrioritySchema,
    dueAt: z
      .string({ required_error: "Deadline wajib diisi" })
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "Format deadline tidak valid",
      }),
  })
  .superRefine((data, ctx) => {
    if (
      data.source === "selected" &&
      (!data.stockOnhandIds || data.stockOnhandIds.length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stockOnhandIds"],
        message: "Pilih minimal 1 baris Stock Onhand terlebih dahulu",
      });
    }

    const hasSinglePic = Boolean(data.assignedTo && data.assignedTo.trim());
    const hasMultiPics = Boolean(data.assigneeIds && data.assigneeIds.length > 0);
    if (!hasSinglePic && !hasMultiPics) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["assignedTo"],
        message: "Pilih minimal 1 PIC Staff untuk tugas DCC",
      });
    }
  });

export const slocActualStatusSchema = z.enum(["MATCH", "UNMATCH"]);
export const labelPresenceSchema = z.enum(["ADA", "TIDAK_ADA"]);

export const updateDccItemsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        slocActualStatus: slocActualStatusSchema.nullable().optional(),
        slocActualNote: z
          .string()
          .trim()
          .max(300, "Catatan lokasi aktual maksimal 300 karakter")
          .nullable()
          .optional(),
        expiredDate: z
          .string()
          .trim()
          .max(32, "Format tanggal expired tidak valid")
          .nullable()
          .optional(),
        fisikGood: z
          .number({ invalid_type_error: "Fisik Good harus berupa angka" })
          .finite("Fisik Good tidak valid")
          .min(0, "Fisik Good tidak boleh negatif")
          .nullable()
          .optional(),
        fisikBad: z
          .number({ invalid_type_error: "Fisik Bad harus berupa angka" })
          .finite("Fisik Bad tidak valid")
          .min(0, "Fisik Bad tidak boleh negatif")
          .nullable()
          .optional(),
        badReason: z
          .string()
          .trim()
          .max(500, "Alasan barang bad maksimal 500 karakter")
          .nullable()
          .optional(),
        salesQty: z
          .number({ invalid_type_error: "Sales harus berupa angka" })
          .finite("Sales tidak valid")
          .min(0, "Sales tidak boleh negatif")
          .nullable()
          .optional(),
        actualQty: z
          .number({ invalid_type_error: "Qty fisik harus berupa angka" })
          .finite("Qty fisik tidak valid")
          .min(0, "Qty fisik tidak boleh negatif")
          .nullable()
          .optional(),
        labelBarcodeProduct: labelPresenceSchema.nullable().optional(),
        labelSloc: labelPresenceSchema.nullable().optional(),
        itemNotes: z
          .string()
          .trim()
          .max(500, "Catatan item maksimal 500 karakter")
          .nullable()
          .optional(),
      })
    )
    .min(1, "Minimal 1 item DCC harus dikirim"),
});

export const bulkDeleteTasksSchema = z.object({
  taskIds: z
    .array(z.string().trim().min(1))
    .min(1, "Pilih minimal 1 tugas untuk dihapus"),
});

