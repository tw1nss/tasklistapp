import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv } from "@/lib/api-auth";
import { runSupersetSyncWithLogging } from "@/lib/auto-sync-scheduler";
import { dccSyncRequestSchema } from "@/lib/validations";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;

    let rawBody: unknown = {};
    const bodyText = await request.text();
    if (bodyText.trim().length > 0) {
      try {
        rawBody = JSON.parse(bodyText);
      } catch {
        return NextResponse.json(
          { error: "Format JSON request sync tidak valid." },
          { status: 400 }
        );
      }
    }

    const parsed = dccSyncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Target sync tidak valid." },
        { status: 400 }
      );
    }

    const outcome = await runSupersetSyncWithLogging({
      target: parsed.data.target,
      triggerType: "MANUAL",
      triggeredBy: `${ctx.user.name} (@${ctx.user.username})`,
      updatedByUserId: ctx.user.id,
    });

    if (!outcome.ok) {
      if (outcome.code === "NO_COOKIE" || outcome.code === "NO_CHART") {
        return NextResponse.json({ error: outcome.error }, { status: 400 });
      }

      if (outcome.code === "SUPERSET_COOKIE_EXPIRED") {
        // Gunakan HTTP 422 (bukan 401) agar sesi login aplikasi internal tidak dianggap expired
        return NextResponse.json(
          {
            error: outcome.error,
            code: "SUPERSET_COOKIE_EXPIRED",
            results: outcome.results,
            counts: outcome.counts,
            lastSyncAt: outcome.lastSyncAt,
            nextAutoSyncAt: outcome.nextAutoSyncAt,
            lastSyncStatus: outcome.lastSyncStatus,
          },
          { status: 422 }
        );
      }

      return NextResponse.json(
        {
          error: outcome.error || "Gagal melakukan sync Superset.",
          results: outcome.results,
          counts: outcome.counts,
          lastSyncAt: outcome.lastSyncAt,
          nextAutoSyncAt: outcome.nextAutoSyncAt,
          lastSyncStatus: outcome.lastSyncStatus,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      results: outcome.results,
      counts: outcome.counts,
      lastSyncAt: outcome.lastSyncAt,
      nextAutoSyncAt: outcome.nextAutoSyncAt,
      lastSyncStatus: outcome.lastSyncStatus,
    });
  } catch (error) {
    console.error("[POST /api/dcc/sync] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan server saat proses sync Superset." },
      { status: 500 }
    );
  }
}
