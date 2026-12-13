import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv } from "@/lib/api-auth";
import { queryReportData } from "@/lib/reports";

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

    return NextResponse.json(result.data);
  } catch (error) {
    console.error("[GET /api/reports] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat data rekap tugas." },
      { status: 500 }
    );
  }
}

