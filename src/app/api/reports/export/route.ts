import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv } from "@/lib/api-auth";
import { escapeCsvCell, queryReportData } from "@/lib/reports";

function formatCsvDateTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const params = request.nextUrl.searchParams;
    const result = await queryReportData(auth.ctx, {
      startDate: params.get("startDate"),
      endDate: params.get("endDate"),
      divisionId: params.get("divisionId"),
      staffId: params.get("staffId"),
    });

    if (!result.ok) return result.response;

    const { filters, summary, tasks } = result.data;

    const headers = [
      "Deadline",
      "Divisi",
      "Nama Staff",
      "Username",
      "Judul Tugas",
      "Prioritas",
      "Status",
      "Waktu Selesai",
      "Waktu Disetujui",
      "Disetujui Oleh",
      "Tepat Waktu (completedAt <= dueAt)",
      "Overdue",
      "Catatan Staff",
      "Catatan Revisi",
    ];

    const lines: string[] = [
      headers.map((h) => escapeCsvCell(h)).join(","),
      ...tasks.map((t) =>
        [
          formatCsvDateTime(t.dueAt),
          t.divisionName,
          t.assigneeName,
          t.assigneeUsername,
          t.title,
          t.priority,
          t.status,
          formatCsvDateTime(t.completedAt),
          formatCsvDateTime(t.approvedAt),
          t.approverName || "",
          t.status === "APPROVED" ? (t.isOnTime ? "YA" : "TIDAK") : "-",
          t.isOverdue ? "YA" : "TIDAK",
          t.staffNotes || "",
          t.revisionNotes || "",
        ]
          .map((cell) => escapeCsvCell(cell))
          .join(",")
      ),
      "",
      [
        "RINGKASAN",
        `Periode: ${filters.startDate} s/d ${filters.endDate}`,
        `Total Tugas: ${summary.totalTasks}`,
        `Selesai (APPROVED): ${summary.approvedCount}`,
        `Persentase Selesai: ${summary.completionRate}%`,
        `On-Time Rate: ${summary.onTimeRate}%`,
      ]
        .map((cell) => escapeCsvCell(cell))
        .join(","),
    ];

    // UTF-8 BOM agar Excel menampilkan karakter dengan benar
    const csvContent = `\uFEFF${lines.join("\r\n")}`;
    const filename = `rekap-tugas-${filters.startDate}_sd_${filters.endDate}.csv`;

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[GET /api/reports/export] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengekspor data rekap CSV." },
      { status: 500 }
    );
  }
}

