/**
 * Helper pemformatan durasi pengerjaan dalam satuan Jam, Menit, dan Detik.
 */
export function formatDuration(
  totalSeconds: number | null | undefined
): string {
  if (
    totalSeconds === null ||
    totalSeconds === undefined ||
    !Number.isFinite(totalSeconds) ||
    totalSeconds < 0
  ) {
    return "-";
  }

  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} jam`);
  if (minutes > 0 || hours > 0) parts.push(`${minutes} menit`);
  parts.push(`${seconds} detik`);

  return parts.join(" ");
}

/**
 * Format durasi ringkas untuk badge tabel:
 * contoh: "01j 14m 32d", "04m 18d", atau "45d".
 */
export function formatDurationCompact(
  totalSeconds: number | null | undefined
): string {
  if (
    totalSeconds === null ||
    totalSeconds === undefined ||
    !Number.isFinite(totalSeconds) ||
    totalSeconds < 0
  ) {
    return "-";
  }

  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  if (hours > 0) {
    return `${pad(hours)}j ${pad(minutes)}m ${pad(seconds)}d`;
  }
  if (minutes > 0) {
    return `${pad(minutes)}m ${pad(seconds)}d`;
  }
  return `${seconds}d`;
}

/**
 * Menghitung selisih detik antara startedAt dan submittedAt (minimal 1 detik).
 */
export function computeDurationSeconds(
  startedAt: Date | string | null | undefined,
  submittedAt: Date | string | null | undefined
): number | null {
  if (!startedAt || !submittedAt) return null;
  const startMs =
    startedAt instanceof Date ? startedAt.getTime() : Date.parse(startedAt);
  const endMs =
    submittedAt instanceof Date
      ? submittedAt.getTime()
      : Date.parse(submittedAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return Math.max(1, Math.round((endMs - startMs) / 1000));
}

/**
 * Menghitung durasi efektif sebuah tugas (final jika sudah selesai, atau live dari startedAt jika sedang berjalan).
 */
export function resolveTaskDurationSeconds(
  task: {
    status: string;
    startedAt?: string | Date | null;
    submittedAt?: string | Date | null;
    completedAt?: string | Date | null;
    durationSeconds?: number | null;
  },
  nowMs: number = Date.now()
): { seconds: number | null; isLive: boolean } {
  if (
    task.durationSeconds !== null &&
    task.durationSeconds !== undefined &&
    Number.isFinite(task.durationSeconds) &&
    task.durationSeconds >= 0 &&
    (task.status === "WAITING_REVIEW" || task.status === "APPROVED")
  ) {
    return { seconds: Math.round(task.durationSeconds), isLive: false };
  }

  const endRef = task.submittedAt ?? task.completedAt;
  if (
    task.startedAt &&
    endRef &&
    (task.status === "WAITING_REVIEW" || task.status === "APPROVED")
  ) {
    return {
      seconds: computeDurationSeconds(task.startedAt, endRef),
      isLive: false,
    };
  }

  if (
    task.startedAt &&
    (task.status === "IN_PROGRESS" ||
      task.status === "BLOCKED" ||
      task.status === "REVISION")
  ) {
    const startMs =
      task.startedAt instanceof Date
        ? task.startedAt.getTime()
        : Date.parse(task.startedAt);
    if (Number.isFinite(startMs)) {
      return {
        seconds: Math.max(0, Math.floor((nowMs - startMs) / 1000)),
        isLive: true,
      };
    }
  }

  return { seconds: null, isLive: false };
}

/**
 * Format durasi proses sync dalam milidetik / detik.
 */
export function formatProcessDurationMs(
  durationMs: number | null | undefined
): string {
  if (
    durationMs === null ||
    durationMs === undefined ||
    !Number.isFinite(durationMs) ||
    durationMs < 0
  ) {
    return "-";
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} ms`;
  }
  const sec = durationMs / 1000;
  if (sec < 60) {
    return `${sec.toFixed(2)} dtk`;
  }
  return formatDuration(Math.round(sec));
}

