import { formatDuration } from "@/lib/duration";

export interface StaffDccReportItem {
  id: string;
  taskId: string;
  taskTitle: string;
  taskStatus: string;
  taskCreatedAt: string;
  taskDueAt: string;
  taskStartedAt?: string | null;
  taskSubmittedAt?: string | null;
  taskDurationSeconds?: number | null;
  taskCompletedAt: string | null;
  taskApprovedAt: string | null;
  approverName: string | null;
  divisionName: string;
  staffName: string;
  staffUsername: string;
  locationName: string;
  productId: string;
  skuNumber: string;
  productName: string;
  rackName: string;
  rackStorageName: string | null;
  slocCode: string | null;
  inventoryStatus: string;
  systemQty: number;
  slocActualStatus: string | null;
  slocActualNote: string | null;
  expiredDate: string | null;
  sisaMsltcDays: number | null;
  fisikGood: number | null;
  fisikBad: number | null;
  badReason: string | null;
  salesQty: number | null;
  actualQty: number | null;
  varianceQty: number | null;
  labelBarcodeProduct: string | null;
  labelSloc: string | null;
  itemNotes: string | null;
  isCounted: boolean;
  updatedAt: string;
}

export interface StaffDccReportSummary {
  totalTasks: number;
  totalRacks: number;
  totalSku: number;
  matchedSku: number;
  varianceSku: number;
  totalSystemQty: number;
  totalFisikGood: number;
  totalFisikBad: number;
  totalSales: number;
  totalActualQty: number;
  totalVarianceQty: number;
  totalDurationSeconds?: number | null;
  measuredTaskCount?: number;
  avgTaskDurationSeconds?: number | null;
  avgSkuDurationSeconds?: number | null;
}

export interface StaffDccReportMeta {
  staffName: string;
  staffUsername: string;
  divisionName: string;
  startDate: string;
  endDate: string;
  rack: string;
  status: "APPROVED" | "WAITING_REVIEW" | "ALL_DONE";
}

export function formatWibDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export function formatStatusLabel(
  status: StaffDccReportMeta["status"]
): string {
  if (status === "APPROVED") return "APPROVED / ACC SPV";
  if (status === "WAITING_REVIEW") return "WAITING REVIEW";
  return "SEMUA SELESAI (APPROVED & WAITING REVIEW)";
}

function formatNum(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "0";
  return val.toLocaleString("id-ID");
}

function formatSignedVar(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "-";
  if (Math.abs(val) < 0.0001) return "0 (Match)";
  return val > 0 ? `+${val.toLocaleString("id-ID")}` : val.toLocaleString("id-ID");
}

/**
 * Generator pesan laporan WhatsApp operasional gudang yang rapi & tidak melebihi batas URL WA.
 */
export function buildWhatsAppDccReportMessage(
  meta: StaffDccReportMeta,
  summary: StaffDccReportSummary,
  items: StaffDccReportItem[]
): string {
  const periodLabel =
    meta.startDate && meta.endDate
      ? meta.startDate === meta.endDate
        ? meta.startDate
        : `${meta.startDate} s/d ${meta.endDate}`
      : meta.startDate || meta.endDate || "Semua Tanggal";

  const lines: string[] = [
    "*LAPORAN DAILY CYCLE COUNT (DCC)*",
    "────────────────────────",
    `• PIC Staff : ${meta.staffName} (@${meta.staffUsername})`,
    `• Divisi    : ${meta.divisionName}`,
    `• Tanggal   : ${periodLabel}`,
    `• Status    : ${formatStatusLabel(meta.status)}`,
  ];

  if (meta.rack) {
    lines.push(`• Filter Rack: ${meta.rack}`);
  }

  lines.push(
    "",
    "*RINGKASAN HASIL HITUNG*",
    `• Total Rack     : ${formatNum(summary.totalRacks)} rack`,
    `• Total SKU      : ${formatNum(summary.totalSku)} SKU`,
    `• SKU Match      : ${formatNum(summary.matchedSku)}`,
    `• SKU Selisih    : ${formatNum(summary.varianceSku)}`,
    `• Fisik Good     : ${formatNum(summary.totalFisikGood)}`,
    `• Fisik Bad      : ${formatNum(summary.totalFisikBad)}`,
    `• Sales          : ${formatNum(summary.totalSales)}`,
    `• Total Fisik    : ${formatNum(summary.totalActualQty)} (Sys: ${formatNum(summary.totalSystemQty)})`
  );

  if (
    summary.totalDurationSeconds !== null &&
    summary.totalDurationSeconds !== undefined
  ) {
    lines.push(
      `• Total Durasi   : ${formatDuration(summary.totalDurationSeconds)}`,
      `• Avg Waktu/Tugas: ${formatDuration(summary.avgTaskDurationSeconds)}`
    );
  }

  if (items.length === 0) {
    lines.push("", "_Tidak ada item DCC pada filter ini._");
    return lines.join("\n");
  }

  if (items.length <= 30) {
    // Tampilkan seluruh daftar SKU dikelompokkan per Rack
    const byRack = new Map<string, StaffDccReportItem[]>();
    for (const item of items) {
      const rack = item.rackName || "(Tanpa Rack)";
      const list = byRack.get(rack) ?? [];
      list.push(item);
      byRack.set(rack, list);
    }

    lines.push("", "*RINCIAN PER RACK & SKU*");
    for (const [rackName, rackItems] of byRack.entries()) {
      const slocLabel = rackItems[0]?.slocCode
        ? ` [SLOC: ${rackItems[0].slocCode}]`
        : "";
      lines.push(`\n*Rack ${rackName}*${slocLabel} (${rackItems.length} SKU)`);

      for (const item of rackItems) {
        const flags: string[] = [];
        if (item.slocActualStatus === "UNMATCH") {
          flags.push(
            `SLOC Unmatch${item.slocActualNote ? `: ${item.slocActualNote}` : ""}`
          );
        }
        if ((item.fisikBad ?? 0) > 0) {
          flags.push(
            `Bad ${formatNum(item.fisikBad)}${item.badReason ? ` (${item.badReason})` : ""}`
          );
        }
        const flagSuffix = flags.length > 0 ? ` | ⚠️ ${flags.join(" • ")}` : "";
        lines.push(
          `- ${item.skuNumber} ${item.productName.slice(0, 38)} | Sys:${formatNum(
            item.systemQty
          )} G:${formatNum(item.fisikGood)} B:${formatNum(
            item.fisikBad
          )} S:${formatNum(item.salesQty)} Tot:${formatNum(
            item.actualQty
          )} Var:${formatSignedVar(item.varianceQty)}${flagSuffix}`
        );
      }
    }
  } else {
    // > 30 baris: tampilkan ringkasan per Rack + daftar item temuan (Variance != 0 / Bad > 0 / SLOC Unmatch)
    const rackStats = new Map<
      string,
      { total: number; matched: number; variance: number; bad: number; unmatch: number }
    >();
    const findings: StaffDccReportItem[] = [];

    for (const item of items) {
      const rack = item.rackName || "(Tanpa Rack)";
      const stat = rackStats.get(rack) ?? {
        total: 0,
        matched: 0,
        variance: 0,
        bad: 0,
        unmatch: 0,
      };
      stat.total += 1;
      const hasVar =
        item.varianceQty !== null && Math.abs(item.varianceQty) >= 0.0001;
      const hasBad = (item.fisikBad ?? 0) > 0;
      const hasUnmatch = item.slocActualStatus === "UNMATCH";

      if (hasVar) stat.variance += 1;
      else stat.matched += 1;
      if (hasBad) stat.bad += item.fisikBad ?? 0;
      if (hasUnmatch) stat.unmatch += 1;

      rackStats.set(rack, stat);
      if (hasVar || hasBad || hasUnmatch) {
        findings.push(item);
      }
    }

    lines.push("", `*RINGKASAN PER RACK (${rackStats.size} Rack)*`);
    const rackEntries = Array.from(rackStats.entries());
    const maxRackLines = 30;
    for (const [rackName, st] of rackEntries.slice(0, maxRackLines)) {
      lines.push(
        `• ${rackName}: ${st.total} SKU (Match:${st.matched}, Selisih:${st.variance}${
          st.bad > 0 ? `, Bad:${formatNum(st.bad)}` : ""
        }${st.unmatch > 0 ? `, SLOC Unmatch:${st.unmatch}` : ""})`
      );
    }
    if (rackEntries.length > maxRackLines) {
      lines.push(`... dan ${rackEntries.length - maxRackLines} rack lainnya.`);
    }

    if (findings.length > 0) {
      lines.push(
        "",
        `*DAFTAR TEMUAN (SELISIH / BAD / SLOC UNMATCH: ${findings.length} SKU)*`
      );
      const maxFindingLines = 25;
      for (const item of findings.slice(0, maxFindingLines)) {
        const notes: string[] = [];
        if (item.varianceQty !== null && Math.abs(item.varianceQty) >= 0.0001) {
          notes.push(`Var ${formatSignedVar(item.varianceQty)}`);
        }
        if ((item.fisikBad ?? 0) > 0) {
          notes.push(
            `Bad ${formatNum(item.fisikBad)}${item.badReason ? ` (${item.badReason})` : ""}`
          );
        }
        if (item.slocActualStatus === "UNMATCH") {
          notes.push(
            `SLOC Unmatch${item.slocActualNote ? ` -> ${item.slocActualNote}` : ""}`
          );
        }
        lines.push(
          `- [${item.rackName}] ${item.skuNumber} ${item.productName.slice(0, 32)} | Sys:${formatNum(
            item.systemQty
          )} Tot:${formatNum(item.actualQty)} | ${notes.join(", ")}`
        );
      }
      if (findings.length > maxFindingLines) {
        lines.push(
          `... dan ${findings.length - maxFindingLines} temuan lainnya (lihat file CSV/PDF terlampir).`
        );
      }
    } else {
      lines.push("", "✅ Semua SKU Match, tidak ada barang Bad maupun SLOC Unmatch.");
    }
  }

  return lines.join("\n");
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  const str = String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
  const safeStr = needsFormulaGuard ? `'${str}` : str;
  if (/[",\r\n]/.test(safeStr)) {
    return `"${safeStr.replace(/"/g, '""')}"`;
  }
  return safeStr;
}

/**
 * Membangun konten CSV dengan BOM UTF-8 sesuai kolom lengkap Report DCC Staff.
 */
export function buildStaffDccCsv(items: StaffDccReportItem[]): string {
  const headers = [
    "Tanggal Tugas",
    "Tanggal ACC",
    "PIC Staff",
    "Judul Tugas",
    "Kode Rack",
    "SLOC",
    "Storage",
    "Product ID",
    "SKU Number",
    "Nama Produk",
    "System Qty",
    "Fisik Good",
    "Fisik Bad",
    "Sales",
    "Total Fisik",
    "Selisih (Variance)",
    "SLOC Actual",
    "Expired Date",
    "Sisa MSLTC (Hari)",
    "Label Barcode",
    "Label SLOC",
    "Alasan Bad",
    "Durasi Pengerjaan",
    "Status",
  ];

  const rows: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];

  for (const item of items) {
    const slocActualDisplay =
      item.slocActualStatus === "UNMATCH" && item.slocActualNote
        ? `UNMATCH (${item.slocActualNote})`
        : item.slocActualStatus ?? "";

    rows.push(
      [
        formatWibDateTime(item.taskDueAt),
        formatWibDateTime(item.taskApprovedAt),
        `${item.staffName} (@${item.staffUsername})`,
        item.taskTitle,
        item.rackName,
        item.slocCode ?? "",
        item.rackStorageName ?? "",
        item.productId,
        item.skuNumber,
        item.productName,
        item.systemQty,
        item.fisikGood ?? "",
        item.fisikBad ?? "",
        item.salesQty ?? "",
        item.actualQty ?? "",
        item.varianceQty ?? "",
        slocActualDisplay,
        item.expiredDate ?? "",
        item.sisaMsltcDays ?? "",
        item.labelBarcodeProduct ?? "",
        item.labelSloc ?? "",
        item.badReason ?? "",
        formatDuration(item.taskDurationSeconds),
        item.taskStatus,
      ]
        .map((cell) => escapeCsvCell(cell))
        .join(",")
    );
  }

  return `\uFEFF${rows.join("\r\n")}`;
}

/**
 * Mengekspor PDF Landscape A4 langsung di sisi browser menggunakan jspdf + jspdf-autotable.
 */
export async function exportStaffDccPdf(
  meta: StaffDccReportMeta,
  summary: StaffDccReportSummary,
  items: StaffDccReportItem[]
): Promise<void> {
  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  const printedAtWib = formatWibDateTime(new Date().toISOString());
  const periodLabel =
    meta.startDate && meta.endDate
      ? `${meta.startDate} s/d ${meta.endDate}`
      : meta.startDate || meta.endDate || "Semua Tanggal";

  // Judul & Header Laporan
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text("Laporan Hasil Daily Cycle Count (DCC)", 14, 14);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `PIC Staff: ${meta.staffName} (@${meta.staffUsername})   |   Divisi: ${meta.divisionName}   |   Periode: ${periodLabel}   |   Status: ${formatStatusLabel(meta.status)}`,
    14,
    20
  );
  doc.text(
    `Tanggal Cetak: ${printedAtWib} WIB${meta.rack ? `   |   Filter Rack: ${meta.rack}` : ""}   |   Total Durasi: ${formatDuration(summary.totalDurationSeconds)}   |   Avg Waktu/Tugas: ${formatDuration(summary.avgTaskDurationSeconds)}`,
    14,
    25
  );

  // Kotak Ringkasan Total
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, 28, 269, 11, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Total Rack: ${formatNum(summary.totalRacks)}   |   Total SKU: ${formatNum(
      summary.totalSku
    )}   |   Match: ${formatNum(summary.matchedSku)}   |   Selisih: ${formatNum(
      summary.varianceSku
    )}   |   Fisik Good: ${formatNum(summary.totalFisikGood)}   |   Fisik Bad: ${formatNum(
      summary.totalFisikBad
    )}   |   Sales: ${formatNum(summary.totalSales)}   |   Total Fisik: ${formatNum(
      summary.totalActualQty
    )}`,
    18,
    35
  );

  const tableHead = [
    [
      "No",
      "Rack",
      "SLOC",
      "SKU",
      "Nama Produk",
      "Sys",
      "Good",
      "Bad",
      "Sales",
      "Total",
      "Var",
      "SLOC Act",
      "Exp Date",
      "Alasan Bad",
      "ACC SPV / Status",
    ],
  ];

  const tableBody = items.map((item, idx) => {
    const slocAct =
      item.slocActualStatus === "UNMATCH"
        ? `UNMATCH${item.slocActualNote ? ` (${item.slocActualNote})` : ""}`
        : item.slocActualStatus || "-";
    const accLabel =
      item.taskStatus === "APPROVED"
        ? `APPROVED${item.approverName ? `\n${item.approverName}` : ""}`
        : item.taskStatus;

    return [
      String(idx + 1),
      item.rackName || "-",
      item.slocCode || "-",
      item.skuNumber || "-",
      item.productName || "-",
      formatNum(item.systemQty),
      item.fisikGood !== null ? formatNum(item.fisikGood) : "-",
      item.fisikBad !== null ? formatNum(item.fisikBad) : "0",
      item.salesQty !== null ? formatNum(item.salesQty) : "0",
      item.actualQty !== null ? formatNum(item.actualQty) : "-",
      formatSignedVar(item.varianceQty),
      slocAct,
      item.expiredDate || "-",
      item.badReason || "-",
      accLabel,
    ];
  });

  autoTable(doc, {
    startY: 42,
    head: tableHead,
    body: tableBody,
    theme: "grid",
    margin: { left: 14, right: 14, bottom: 14 },
    styles: {
      fontSize: 7,
      cellPadding: 1.8,
      overflow: "linebreak",
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [13, 148, 136],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "left",
    },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 22 },
      2: { cellWidth: 16 },
      3: { cellWidth: 24 },
      4: { cellWidth: 42 },
      5: { cellWidth: 11, halign: "right" },
      6: { cellWidth: 11, halign: "right" },
      7: { cellWidth: 10, halign: "right" },
      8: { cellWidth: 11, halign: "right" },
      9: { cellWidth: 12, halign: "right", fontStyle: "bold" },
      10: { cellWidth: 16, halign: "right", fontStyle: "bold" },
      11: { cellWidth: 20 },
      12: { cellWidth: 18 },
      13: { cellWidth: 24 },
      14: { cellWidth: 24 },
    },
    didParseCell(data) {
      if (data.section === "body" && data.column.index === 10) {
        const raw = String(data.cell.raw ?? "");
        if (raw.includes("Match")) {
          data.cell.styles.textColor = [5, 150, 105];
        } else if (raw !== "-") {
          data.cell.styles.textColor = [220, 38, 38];
        }
      }
      if (data.section === "body" && data.column.index === 14) {
        const raw = String(data.cell.raw ?? "");
        if (raw.startsWith("APPROVED")) {
          data.cell.styles.textColor = [5, 150, 105];
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
    didDrawPage() {
      const pageCount = doc.getNumberOfPages();
      const currentPage = doc.getCurrentPageInfo().pageNumber;
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Halaman ${currentPage} dari ${pageCount}`,
        283,
        204,
        { align: "right" }
      );
    },
  });

  const datePart =
    meta.startDate && meta.endDate
      ? `${meta.startDate}_sd_${meta.endDate}`
      : "semua";
  doc.save(`report-dcc-${meta.staffUsername}-${datePart}.pdf`);
}

