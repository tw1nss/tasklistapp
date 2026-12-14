import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv, resolveDivisionScope } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { escapeCsvCell, parseReportDateRange } from "@/lib/reports";

function formatCsvDateTime(date: Date | null): string {
  if (!date) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const params = request.nextUrl.searchParams;

    const scope = resolveDivisionScope(ctx, params.get("divisionId"));
    if (!scope.ok) return scope.response;

    const rangeResult = parseReportDateRange(
      params.get("startDate"),
      params.get("endDate")
    );
    if (!rangeResult.ok) return rangeResult.response;

    const { range } = rangeResult;
    const staffId = params.get("staffId")?.trim() || undefined;

    if (staffId && !ctx.isAllDivisions) {
      const targetStaff = await prisma.user.findUnique({
        where: { id: staffId },
        select: { id: true, divisionId: true },
      });
      if (targetStaff && targetStaff.divisionId !== ctx.allowedDivisionId) {
        return NextResponse.json(
          {
            error:
              "Akses ditolak. Anda tidak dapat mengekspor detail DCC Staff lintas divisi.",
          },
          { status: 403 }
        );
      }
    }

    const dccTasks = await prisma.task.findMany({
      where: {
        taskType: "DCC",
        ...(scope.divisionId ? { divisionId: scope.divisionId } : {}),
        ...(staffId ? { assignedTo: staffId } : {}),
        OR: [
          { dueAt: { gte: range.startDate, lte: range.endDate } },
          { createdAt: { gte: range.startDate, lte: range.endDate } },
          { completedAt: { gte: range.startDate, lte: range.endDate } },
          { approvedAt: { gte: range.startDate, lte: range.endDate } },
        ],
      },
      orderBy: [{ createdAt: "desc" }],
      include: {
        division: { select: { name: true } },
        assignee: { select: { name: true, username: true } },
        dccItems: {
          orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        },
      },
    });

    const headers = [
      "Tanggal",
      "Divisi",
      "PIC Staff",
      "Rack",
      "SLOC Existing",
      "Storage / Room",
      "Product ID",
      "SKU",
      "Nama Produk",
      "SLOC Actual",
      "Lokasi Aktual (Jika Unmatch)",
      "Expired Date",
      "Sisa MSLTC (Hari)",
      "System Qty",
      "Fisik Good",
      "Fisik Bad",
      "Alasan Barang Bad",
      "Sales Qty",
      "Actual Qty (Total)",
      "Variance",
      "Label Barcode",
      "Label SLOC",
      "Status Tugas",
      "Catatan",
    ];

    const rows: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];

    let totalSku = 0;
    let totalMatched = 0;
    let totalVariance = 0;

    for (const task of dccTasks) {
      const taskDate = formatCsvDateTime(
        task.approvedAt ?? task.completedAt ?? task.createdAt
      );
      for (const item of task.dccItems) {
        totalSku += 1;
        if (item.isCounted && item.varianceQty !== null) {
          if (Math.abs(item.varianceQty) < 0.0001) {
            totalMatched += 1;
          } else {
            totalVariance += 1;
          }
        }

        const combinedNotes = [item.itemNotes, task.staffNotes]
          .filter((n) => n && n.trim().length > 0)
          .join(" | ");

        rows.push(
          [
            taskDate,
            task.division.name,
            `${task.assignee.name} (@${task.assignee.username})`,
            item.rackName,
            item.slocCode ?? "",
            item.rackStorageName ?? "",
            item.productId,
            item.skuNumber,
            item.productName,
            item.slocActualStatus ?? "",
            item.slocActualNote ?? "",
            item.expiredDate ?? "",
            item.sisaMsltcDays !== null ? item.sisaMsltcDays : "",
            item.systemQty,
            item.fisikGood !== null ? item.fisikGood : "",
            item.fisikBad !== null ? item.fisikBad : "",
            item.badReason ?? "",
            item.salesQty !== null ? item.salesQty : "",
            item.actualQty !== null ? item.actualQty : "",
            item.varianceQty !== null ? item.varianceQty : "",
            item.labelBarcodeProduct ?? "",
            item.labelSloc ?? "",
            task.status,
            combinedNotes,
          ]
            .map((cell) => escapeCsvCell(cell))
            .join(",")
        );
      }
    }

    rows.push("");
    rows.push(
      [
        "RINGKASAN DCC",
        `Periode: ${range.startDateStr} s/d ${range.endDateStr}`,
        `Total Tugas DCC: ${dccTasks.length}`,
        `Total SKU: ${totalSku}`,
        `SKU Match: ${totalMatched}`,
        `SKU Selisih: ${totalVariance}`,
      ]
        .map((cell) => escapeCsvCell(cell))
        .join(",")
    );

    const csvContent = `\uFEFF${rows.join("\r\n")}`;
    const filename = `detail-dcc-${range.startDateStr}_sd_${range.endDateStr}.csv`;

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[GET /api/reports/dcc-export] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengekspor detail hasil DCC (CSV)." },
      { status: 500 }
    );
  }
}

