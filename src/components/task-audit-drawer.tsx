"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Timer,
  X,
} from "lucide-react";
import {
  DccComparisonTable,
  type DccComparisonItem,
  type DccComparisonSummary,
} from "@/components/dcc-comparison-table";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import { formatRoleLabel } from "@/lib/constants";
import { formatDuration, resolveTaskDurationSeconds } from "@/lib/duration";

interface AuditLogEntry {
  id: string;
  action: string;
  notes: string | null;
  createdAt: string;
  actor: {
    id: string;
    name: string;
    username: string;
    role: string;
  };
  oldValue: unknown;
  newValue: unknown;
}

interface AuditTaskSummary {
  id: string;
  title: string;
  taskType?: "GENERAL" | "DCC";
  status: string;
  priority: string;
  dueAt: string;
  startedAt?: string | null;
  submittedAt?: string | null;
  completedAt?: string | null;
  durationSeconds?: number | null;
  proofUrls?: string[];
  proofUrl: string | null;
  staffNotes: string | null;
  revisionNotes: string | null;
  division: { id: string; name: string };
  assignee: { id: string; name: string; username: string };
  approver: { id: string; name: string } | null;
  checklists: { id: string; label: string; isChecked: boolean }[];
  dccItems?: DccComparisonItem[];
  dccSummary?: DccComparisonSummary;
}

interface TaskAuditDrawerProps {
  taskId: string | null;
  onClose: () => void;
}

const ACTION_BADGE_STYLES: Record<string, string> = {
  CREATED: "bg-blue-50 text-blue-700 border-blue-200",
  EDITED: "bg-slate-100 text-slate-700 border-slate-200",
  STATUS_CHANGED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  HANDOVER: "bg-cyan-50 text-cyan-800 border-cyan-200",
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REVISED: "bg-amber-50 text-amber-800 border-amber-200",
  DELETED: "bg-red-50 text-red-700 border-red-200",
};

const ACTION_LABELS: Record<string, string> = {
  CREATED: "Dibuat",
  EDITED: "Diubah",
  STATUS_CHANGED: "Perubahan Status",
  HANDOVER: "Handover Shift",
  APPROVED: "Disetujui SPV",
  REVISED: "Diminta Revisi",
  DELETED: "Dihapus",
};

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function renderSafeValueEntries(value: unknown): [string, string][] {
  if (!value) return [];
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return [["nilai", String(value)]];
  }
  if (Array.isArray(value)) {
    return [["daftar", value.map((v) => String(v)).join(", ")]];
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => [
        k,
        Array.isArray(v)
          ? v.map((item) => String(item)).join(", ")
          : typeof v === "object"
            ? JSON.stringify(v)
            : String(v),
      ]);
  }
  return [];
}

export function TaskAuditDrawer({ taskId, onClose }: TaskAuditDrawerProps) {
  const [task, setTask] = useState<AuditTaskSummary | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!taskId) return;

    let cancelled = false;
    async function load() {
      setIsLoading(true);
      setError(null);
      setTask(null);
      setLogs([]);

      try {
        const res = await fetch(`/api/tasks/${taskId}/audit-logs`, {
          cache: "no-store",
        });
        if (handleUnauthorizedResponse(res)) return;
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal memuat riwayat audit log.");
        }
        if (!cancelled) {
          setTask(data?.task ?? null);
          setLogs(data?.logs ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Gagal memuat riwayat audit log."
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  if (!taskId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Riwayat Audit Log Tugas
              </h2>
              <p className="text-xs text-slate-500">
                Histori perubahan, handover shift, dan review SPV
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup drawer audit log"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <p className="text-sm font-medium">Memuat riwayat audit...</p>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          ) : (
            <div className="space-y-5">
              {task && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-500">
                      {task.division.name} • PIC: {task.assignee.name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {task.taskType === "DCC" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          <Boxes className="h-3 w-3" />
                          DCC
                        </span>
                      )}
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-800">
                        {task.status}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-1.5 text-base font-bold text-slate-900">
                    {task.title}
                  </h3>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                    <Clock className="h-3.5 w-3.5" />
                    Deadline: {formatDateTime(task.dueAt)}
                  </p>
                  {(() => {
                    const dur = resolveTaskDurationSeconds(task);
                    if (dur.seconds === null) return null;
                    return (
                      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-200">
                        <Timer className="h-3.5 w-3.5" />
                        <span>
                          Durasi Pengerjaan: {formatDuration(dur.seconds)}
                          {dur.isLive ? " (berjalan)" : ""}
                        </span>
                      </p>
                    );
                  })()}
                  {task.taskType === "DCC" &&
                    task.dccItems &&
                    task.dccItems.length > 0 && (
                      <div className="mt-3 border-t border-slate-200 pt-3">
                        <DccComparisonTable
                          items={task.dccItems}
                          summary={task.dccSummary}
                          compact
                        />
                      </div>
                    )}
                  {task.checklists.length > 0 && (
                    <div className="mt-3 space-y-1 border-t border-slate-200 pt-2.5">
                      <p className="text-xs font-semibold text-slate-700">
                        Sub-Checklist:
                      </p>
                      {task.checklists.map((c) => (
                        <p
                          key={c.id}
                          className="flex items-center gap-1.5 text-xs text-slate-600"
                        >
                          <CheckCircle2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              c.isChecked
                                ? "text-emerald-600"
                                : "text-slate-300"
                            }`}
                          />
                          <span
                            className={
                              c.isChecked ? "text-slate-800" : "text-slate-500"
                            }
                          >
                            {c.label}
                          </span>
                        </p>
                      ))}
                    </div>
                  )}
                  {(() => {
                    const urls =
                      task.proofUrls && task.proofUrls.length > 0
                        ? task.proofUrls
                        : task.proofUrl
                          ? [task.proofUrl]
                          : [];
                    if (urls.length === 0) return null;
                    return (
                      <div className="mt-3 border-t border-slate-200 pt-3">
                        <p className="mb-1.5 text-xs font-semibold text-slate-700">
                          Foto Bukti Kerja ({urls.length}):
                        </p>
                        <div
                          className={`grid gap-2 ${
                            urls.length === 1 ? "grid-cols-1" : "grid-cols-2"
                          }`}
                        >
                          {urls.map((url, idx) => (
                            <a
                              key={url}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block overflow-hidden rounded-lg border border-slate-200 bg-white"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={url}
                                alt={`Bukti kerja ${idx + 1} - ${task.title}`}
                                className="h-36 w-full object-contain bg-slate-950/5"
                              />
                            </a>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {logs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                  Belum ada catatan audit log pada tugas ini.
                </div>
              ) : (
                <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
                  {logs.map((entry) => {
                    const oldPairs = renderSafeValueEntries(entry.oldValue);
                    const newPairs = renderSafeValueEntries(entry.newValue);
                    const badgeStyle =
                      ACTION_BADGE_STYLES[entry.action] ||
                      "bg-slate-100 text-slate-700 border-slate-200";

                    return (
                      <li key={entry.id} className="relative">
                        <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-blue-600 ring-2 ring-blue-100" />
                        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeStyle}`}
                            >
                              {ACTION_LABELS[entry.action] || entry.action}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {formatDateTime(entry.createdAt)}
                            </span>
                          </div>

                          <p className="mt-1.5 text-xs font-semibold text-slate-800">
                            Oleh: {entry.actor.name}{" "}
                            <span className="font-normal text-slate-500">
                              (@{entry.actor.username} •{" "}
                              {formatRoleLabel(entry.actor.role)})
                            </span>
                          </p>

                          {entry.notes && (
                            <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                              {entry.notes}
                            </p>
                          )}

                          {(oldPairs.length > 0 || newPairs.length > 0) && (
                            <div className="mt-2 grid gap-2 text-[11px] sm:grid-cols-2">
                              {oldPairs.length > 0 && (
                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                                  <p className="font-bold text-slate-600">
                                    Sebelum
                                  </p>
                                  <dl className="mt-1 space-y-0.5 text-slate-600">
                                    {oldPairs.map(([k, v]) => (
                                      <div key={k} className="truncate">
                                        <span className="font-semibold">
                                          {k}:
                                        </span>{" "}
                                        {v}
                                      </div>
                                    ))}
                                  </dl>
                                </div>
                              )}
                              {newPairs.length > 0 && (
                                <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-2">
                                  <p className="font-bold text-blue-800">
                                    Sesudah
                                  </p>
                                  <dl className="mt-1 space-y-0.5 text-slate-700">
                                    {newPairs.map(([k, v]) => (
                                      <div key={k} className="truncate">
                                        <span className="font-semibold">
                                          {k}:
                                        </span>{" "}
                                        {v}
                                      </div>
                                    ))}
                                  </dl>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

