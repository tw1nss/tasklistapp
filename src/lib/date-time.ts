const APP_TIMEZONE = "Asia/Jakarta";
const WIB_OFFSET = "+07:00";

const wibDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Mengembalikan tanggal YYYY-MM-DD berdasarkan zona waktu Asia/Jakarta (WIB, UTC+7),
 * tidak terpengaruh timezone OS server (misal Ubuntu Lightsail yang default UTC).
 */
export function formatWibDate(date: Date = new Date()): string {
  return wibDateFormatter.format(date);
}

/**
 * Mengembalikan batas awal (00:00:00.000 WIB) dan akhir (23:59:59.999 WIB) untuk tanggal YYYY-MM-DD.
 */
export function getWibDayRange(dateStr: string = formatWibDate()): {
  dateStr: string;
  startOfDay: Date;
  endOfDay: Date;
} {
  const startOfDay = new Date(`${dateStr}T00:00:00.000${WIB_OFFSET}`);
  const endOfDay = new Date(`${dateStr}T23:59:59.999${WIB_OFFSET}`);
  return { dateStr, startOfDay, endOfDay };
}

/**
 * Menghitung deadline tugas rutin berdasarkan tipe jadwal dalam zona waktu WIB.
 */
export function computeRoutineDueAtWib(
  scheduleType: string,
  todayWibDateStr: string = formatWibDate()
): Date {
  switch (scheduleType) {
    case "SHIFT_1":
      return new Date(`${todayWibDateStr}T15:00:00.000${WIB_OFFSET}`);
    case "SHIFT_2":
      return new Date(`${todayWibDateStr}T23:00:00.000${WIB_OFFSET}`);
    case "WEEKLY": {
      const base = new Date(`${todayWibDateStr}T17:00:00.000${WIB_OFFSET}`);
      base.setUTCDate(base.getUTCDate() + 6);
      return base;
    }
    case "DAILY":
    default:
      return new Date(`${todayWibDateStr}T17:00:00.000${WIB_OFFSET}`);
  }
}

export function addDaysToWibDate(dateStr: string, deltaDays: number): string {
  const anchor = new Date(`${dateStr}T12:00:00.000${WIB_OFFSET}`);
  anchor.setUTCDate(anchor.getUTCDate() + deltaDays);
  return formatWibDate(anchor);
}

