import { NextRequest, NextResponse } from "next/server";
import {
  parseJsonBody,
  requireAllDivisions,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { updateSupersetConfigSchema } from "@/lib/validations";

function maskSecret(secret: string | null | undefined): string {
  if (!secret || !secret.trim()) return "";
  const len = secret.trim().length;
  return `Tersimpan (${len} karakter) • ••••••••••••••••`;
}

async function getDccCounts() {
  const [stockOnhand, slocMaster, msltc, rackMaster] = await Promise.all([
    prisma.stockOnhand.count(),
    prisma.slocMaster.count(),
    prisma.msltcItem.count(),
    prisma.rackMaster.count(),
  ]);
  return { stockOnhand, slocMaster, msltc, rackMaster };
}

export async function GET() {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const [config, counts] = await Promise.all([
      prisma.supersetConfig.findFirst({
        orderBy: { updatedAt: "desc" },
      }),
      getDccCounts(),
    ]);

    return NextResponse.json({
      config: {
        id: config?.id ?? null,
        hasCookie: Boolean(config?.cookieHeader && config.cookieHeader.trim()),
        cookieMasked: maskSecret(config?.cookieHeader),
        hasCsrfToken: Boolean(config?.csrfToken && config.csrfToken.trim()),
        stockOnhandUrl: config?.stockOnhandUrl ?? "",
        slocMasterUrl: config?.slocMasterUrl ?? "",
        msltcUrl: config?.msltcUrl ?? "",
        rackMasterUrl: config?.rackMasterUrl ?? "",
        lastSyncAt: config?.lastSyncAt ? config.lastSyncAt.toISOString() : null,
        lastSyncStatus: config?.lastSyncStatus ?? null,
        updatedAt: config?.updatedAt ? config.updatedAt.toISOString() : null,
      },
      counts,
      canEditConfig: ctx.isAllDivisions,
    });
  } catch (error) {
    console.error("[GET /api/dcc/config] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat konfigurasi Superset DCC." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const forbidden = requireAllDivisions(ctx);
    if (forbidden) return forbidden;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateSupersetConfigSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Konfigurasi Superset tidak valid.",
        },
        { status: 400 }
      );
    }

    const input = parsed.data;

    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.supersetConfig.findFirst({
        orderBy: { updatedAt: "desc" },
      });

      const nextCookie =
        input.cookieHeader !== undefined && input.cookieHeader.length > 0
          ? input.cookieHeader
          : existing?.cookieHeader ?? "";

      const nextCsrf =
        input.csrfToken !== undefined
          ? input.csrfToken || null
          : existing?.csrfToken ?? null;

      const payload = {
        cookieHeader: nextCookie,
        csrfToken: nextCsrf,
        stockOnhandUrl:
          input.stockOnhandUrl !== undefined
            ? input.stockOnhandUrl || null
            : existing?.stockOnhandUrl ?? null,
        slocMasterUrl:
          input.slocMasterUrl !== undefined
            ? input.slocMasterUrl || null
            : existing?.slocMasterUrl ?? null,
        msltcUrl:
          input.msltcUrl !== undefined
            ? input.msltcUrl || null
            : existing?.msltcUrl ?? null,
        rackMasterUrl:
          input.rackMasterUrl !== undefined
            ? input.rackMasterUrl || null
            : existing?.rackMasterUrl ?? null,
        updatedBy: ctx.user.id,
      };

      if (existing) {
        return tx.supersetConfig.update({
          where: { id: existing.id },
          data: payload,
        });
      }

      return tx.supersetConfig.create({
        data: payload,
      });
    });

    const counts = await getDccCounts();

    return NextResponse.json({
      success: true,
      config: {
        id: saved.id,
        hasCookie: Boolean(saved.cookieHeader && saved.cookieHeader.trim()),
        cookieMasked: maskSecret(saved.cookieHeader),
        hasCsrfToken: Boolean(saved.csrfToken && saved.csrfToken.trim()),
        stockOnhandUrl: saved.stockOnhandUrl ?? "",
        slocMasterUrl: saved.slocMasterUrl ?? "",
        msltcUrl: saved.msltcUrl ?? "",
        rackMasterUrl: saved.rackMasterUrl ?? "",
        lastSyncAt: saved.lastSyncAt ? saved.lastSyncAt.toISOString() : null,
        lastSyncStatus: saved.lastSyncStatus ?? null,
        updatedAt: saved.updatedAt.toISOString(),
      },
      counts,
      canEditConfig: ctx.isAllDivisions,
    });
  } catch (error) {
    console.error("[PUT /api/dcc/config] Error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan konfigurasi Superset DCC." },
      { status: 500 }
    );
  }
}

