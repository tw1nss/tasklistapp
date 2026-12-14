import { NextResponse } from "next/server";
import { getAuthenticatedUser, type SafeUser } from "@/lib/session";
import type { ScheduleType } from "@/lib/constants";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function isAllDivisionAccess(user: SafeUser): boolean {
  return user.divisiAkses === "ALL";
}

/**
 * Mengembalikan divisionId yang diizinkan untuk LEADER_SPV dengan scope terbatas,
 * atau null jika user memiliki divisiAkses === "ALL".
 */
export function getScopedDivisionId(user: SafeUser): string | null {
  if (isAllDivisionAccess(user)) {
    return null;
  }
  return user.divisiAkses || user.divisionId;
}

export function canAccessDivision(
  user: SafeUser,
  targetDivisionId: string
): boolean {
  const scopedDivisionId = getScopedDivisionId(user);
  if (scopedDivisionId === null) {
    return true;
  }
  return scopedDivisionId === targetDivisionId;
}

export function assertDivisionAccess(
  user: SafeUser,
  targetDivisionId: string
): NextResponse | null {
  if (!canAccessDivision(user, targetDivisionId)) {
    return NextResponse.json(
      {
        error:
          "Akses ditolak. Anda tidak memiliki izin untuk mengelola data divisi lain.",
      },
      { status: 403 }
    );
  }
  return null;
}

export function assertAllDivisionAccess(
  user: SafeUser
): NextResponse | null {
  if (!isAllDivisionAccess(user)) {
    return NextResponse.json(
      {
        error:
          "Akses ditolak. Fitur ini hanya dapat diakses oleh LEADER_SPV dengan divisiAkses ALL.",
      },
      { status: 403 }
    );
  }
  return null;
}

export async function requireLeaderSession(): Promise<
  | { ok: true; user: SafeUser }
  | { ok: false; response: NextResponse }
> {
  const user = await getAuthenticatedUser();

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi tidak valid atau akun nonaktif. Silakan login ulang." },
        { status: 401 }
      ),
    };
  }

  if (user.role !== "LEADER_SPV") {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Akses ditolak. Endpoint ini hanya dapat diakses oleh role LEADER_SPV.",
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user };
}

/**
 * Rentang awal & akhir "hari ini" menurut zona waktu WIB (UTC+7).
 */
export function getTodayWibBounds(now: Date = new Date()): {
  startOfDayUtc: Date;
  endOfDayUtc: Date;
  dateLabel: string;
  year: number;
  month: number;
  day: number;
} {
  const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
  const wibNow = new Date(now.getTime() + WIB_OFFSET_MS);

  const year = wibNow.getUTCFullYear();
  const month = wibNow.getUTCMonth();
  const day = wibNow.getUTCDate();

  const startOfDayUtc = new Date(
    Date.UTC(year, month, day, 0, 0, 0, 0) - WIB_OFFSET_MS
  );
  const endOfDayUtc = new Date(
    Date.UTC(year, month, day, 23, 59, 59, 999) - WIB_OFFSET_MS
  );

  const mm = String(month + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");

  return {
    startOfDayUtc,
    endOfDayUtc,
    dateLabel: `${year}-${mm}-${dd}`,
    year,
    month,
    day,
  };
}

/**
 * Menghitung deadline default (UTC Date) untuk tugas rutin berdasarkan scheduleType (WIB).
 */
export function getScheduleDueAtUtc(
  scheduleType: ScheduleType,
  now: Date = new Date()
): Date {
  const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
  const { year, month, day } = getTodayWibBounds(now);

  switch (scheduleType) {
    case "SHIFT_1":
      return new Date(Date.UTC(year, month, day, 15, 0, 0, 0) - WIB_OFFSET_MS);
    case "SHIFT_2":
      return new Date(Date.UTC(year, month, day, 23, 0, 0, 0) - WIB_OFFSET_MS);
    case "WEEKLY":
      return new Date(
        Date.UTC(year, month, day + 6, 17, 0, 0, 0) - WIB_OFFSET_MS
      );
    case "DAILY":
    default:
      return new Date(
        Date.UTC(year, month, day, 23, 59, 0, 0) - WIB_OFFSET_MS
      );
  }
}
