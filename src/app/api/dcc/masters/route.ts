import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { safeParseRawJson } from "@/lib/superset-sync";

const ALLOWED_PAGE_SIZES = [25, 50, 100] as const;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const params = request.nextUrl.searchParams;
    const type = params.get("type")?.trim() || "sloc";
    const q = params.get("q")?.trim() || "";

    const rawPage = Number(params.get("page") || "1");
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const rawPageSize = Number(params.get("pageSize") || "25");
    const pageSize = (ALLOWED_PAGE_SIZES as readonly number[]).includes(
      rawPageSize
    )
      ? rawPageSize
      : 25;

    if (type !== "sloc" && type !== "msltc" && type !== "rack") {
      return NextResponse.json(
        { error: "Tipe master tidak valid. Gunakan sloc, msltc, atau rack." },
        { status: 400 }
      );
    }

    const [slocCount, msltcCount, rackCount] = await Promise.all([
      prisma.slocMaster.count(),
      prisma.msltcItem.count(),
      prisma.rackMaster.count(),
    ]);

    if (type === "sloc") {
      const where = q
        ? {
            OR: [
              { slocCode: { contains: q } },
              { slocName: { contains: q } },
              { locationName: { contains: q } },
              { category: { contains: q } },
              { rawJson: { contains: q } },
            ],
          }
        : undefined;

      const [totalRecords, rows] = await Promise.all([
        prisma.slocMaster.count({ where }),
        prisma.slocMaster.findMany({
          where,
          orderBy: { slocCode: "asc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      return NextResponse.json({
        type,
        counts: { sloc: slocCount, msltc: msltcCount, rack: rackCount },
        items: rows.map((row) => ({
          ...row,
          rawData: safeParseRawJson(row.rawJson),
          syncedAt: row.syncedAt.toISOString(),
        })),
        pagination: {
          page,
          pageSize,
          totalRecords,
          totalPages: Math.max(1, Math.ceil(totalRecords / pageSize)),
        },
      });
    }

    if (type === "msltc") {
      const where = q
        ? {
            OR: [
              { skuNumber: { contains: q } },
              { productName: { contains: q } },
              { rackName: { contains: q } },
              { locationName: { contains: q } },
              { statusMsltc: { contains: q } },
              { rawJson: { contains: q } },
            ],
          }
        : undefined;

      const [totalRecords, rows] = await Promise.all([
        prisma.msltcItem.count({ where }),
        prisma.msltcItem.findMany({
          where,
          orderBy: [{ remainingDays: "asc" }, { skuNumber: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      return NextResponse.json({
        type,
        counts: { sloc: slocCount, msltc: msltcCount, rack: rackCount },
        items: rows.map((row) => ({
          ...row,
          rawData: safeParseRawJson(row.rawJson),
          syncedAt: row.syncedAt.toISOString(),
        })),
        pagination: {
          page,
          pageSize,
          totalRecords,
          totalPages: Math.max(1, Math.ceil(totalRecords / pageSize)),
        },
      });
    }

    // type === "rack"
    const where = q
      ? {
          OR: [
            { rackName: { contains: q } },
            { zone: { contains: q } },
            { aisle: { contains: q } },
            { locationName: { contains: q } },
            { slocCode: { contains: q } },
            { rackStorageName: { contains: q } },
            { rawJson: { contains: q } },
          ],
        }
      : undefined;

    const [totalRecords, rows] = await Promise.all([
      prisma.rackMaster.count({ where }),
      prisma.rackMaster.findMany({
        where,
        orderBy: [{ zone: "asc" }, { rackName: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return NextResponse.json({
      type,
      counts: { sloc: slocCount, msltc: msltcCount, rack: rackCount },
      items: rows.map((row) => ({
        ...row,
        rawData: safeParseRawJson(row.rawJson),
        syncedAt: row.syncedAt.toISOString(),
      })),
      pagination: {
        page,
        pageSize,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / pageSize)),
      },
    });
  } catch (error) {
    console.error("[GET /api/dcc/masters] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat Master Data DCC." },
      { status: 500 }
    );
  }
}

