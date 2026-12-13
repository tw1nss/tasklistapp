import { NextResponse } from "next/server";
import { isAdminRole } from "@/lib/constants";
import { ensureSqlitePragmas } from "@/lib/prisma";
import { getAuthenticatedUser, type SafeUser } from "@/lib/session";

export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  username: true,
  role: true,
  divisionId: true,
  divisiAkses: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  updatedBy: true,
  division: {
    select: {
      id: true,
      name: true,
    },
  },
} as const;

export interface LeaderContext {
  user: SafeUser;
  isAllDivisions: boolean;
  allowedDivisionId: string | null;
}

export type LeaderAuthResult =
  | { ok: true; ctx: LeaderContext }
  | { ok: false; response: NextResponse };

export type AuthenticatedUserResult =
  | { ok: true; user: SafeUser }
  | { ok: false; response: NextResponse };

export async function requireAuthenticatedUser(): Promise<AuthenticatedUserResult> {
  await ensureSqlitePragmas();

  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi tidak valid atau sudah berakhir. Silakan login kembali." },
        { status: 401 }
      ),
    };
  }

  return { ok: true, user };
}

export async function requireLeaderSpv(): Promise<LeaderAuthResult> {
  await ensureSqlitePragmas();

  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi tidak valid atau sudah berakhir. Silakan login kembali." },
        { status: 401 }
      ),
    };
  }

  if (!isAdminRole(user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Akses ditolak. Fitur ini hanya untuk SPV / Leader." },
        { status: 403 }
      ),
    };
  }

  const isAllDivisions = user.divisiAkses === "ALL";
  const allowedDivisionId = isAllDivisions
    ? null
    : user.divisiAkses || user.divisionId;

  return {
    ok: true,
    ctx: {
      user,
      isAllDivisions,
      allowedDivisionId,
    },
  };
}

export function requireAllDivisions(ctx: LeaderContext): NextResponse | null {
  if (!ctx.isAllDivisions) {
    return NextResponse.json(
      {
        error:
          "Akses ditolak. Hanya Leader/SPV dengan akses ALL yang dapat mengelola divisi.",
      },
      { status: 403 }
    );
  }
  return null;
}

export function assertDivisionAccess(
  ctx: LeaderContext,
  targetDivisionId: string
): NextResponse | null {
  if (ctx.isAllDivisions) {
    return null;
  }

  if (targetDivisionId !== ctx.allowedDivisionId) {
    return NextResponse.json(
      {
        error:
          "Akses ditolak. Anda tidak memiliki izin untuk mengakses atau mengubah data lintas divisi.",
      },
      { status: 403 }
    );
  }

  return null;
}

export function resolveDivisionScope(
  ctx: LeaderContext,
  requestedDivisionId?: string | null
):
  | { ok: true; divisionId: string | undefined }
  | { ok: false; response: NextResponse } {
  const cleaned = requestedDivisionId?.trim() || undefined;

  if (ctx.isAllDivisions) {
    return { ok: true, divisionId: cleaned };
  }

  if (cleaned && cleaned !== ctx.allowedDivisionId) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Akses ditolak. Anda hanya dapat mengakses data pada divisi Anda sendiri.",
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, divisionId: ctx.allowedDivisionId ?? undefined };
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Format JSON request tidak valid." },
        { status: 400 }
      ),
    };
  }
}

