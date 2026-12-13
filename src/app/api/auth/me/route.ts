import { NextRequest, NextResponse } from "next/server";
import {
  buildClearSessionCookieOptions,
  shouldUseSecureCookie,
  verifySessionToken,
} from "@/lib/auth";
import { SESSION_COOKIE_NAME, USER_ROLES } from "@/lib/constants";
import { ensureSqlitePragmas, prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    await ensureSqlitePragmas();

    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!token) {
      return NextResponse.json(
        { error: "Sesi tidak ditemukan. Silakan login kembali." },
        { status: 401 }
      );
    }

    const session = await verifySessionToken(token);
    if (!session) {
      const response = NextResponse.json(
        { error: "Sesi tidak valid atau sudah kedaluwarsa." },
        { status: 401 }
      );
      response.cookies.set(
        buildClearSessionCookieOptions(shouldUseSecureCookie(request))
      );
      return response;
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        divisionId: true,
        divisiAkses: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        division: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (
      !user ||
      !user.isActive ||
      !(USER_ROLES as readonly string[]).includes(user.role)
    ) {
      const response = NextResponse.json(
        { error: "Akun tidak ditemukan atau tidak aktif." },
        { status: 401 }
      );
      response.cookies.set(
        buildClearSessionCookieOptions(shouldUseSecureCookie(request))
      );
      return response;
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error("[GET /api/auth/me] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat profil pengguna." },
      { status: 500 }
    );
  }
}

