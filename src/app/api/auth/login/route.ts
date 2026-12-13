import { NextRequest, NextResponse } from "next/server";
import {
  buildSessionCookieOptions,
  getDefaultRedirectForRole,
  shouldUseSecureCookie,
  signSessionToken,
} from "@/lib/auth";
import { USER_ROLES, type UserRole } from "@/lib/constants";
import { verifyPassword } from "@/lib/password";
import { ensureSqlitePragmas, prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validations";

export async function POST(request: NextRequest) {
  try {
    await ensureSqlitePragmas();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Format request tidak valid." },
        { status: 400 }
      );
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      const firstError =
        parsed.error.issues[0]?.message || "Username dan password wajib diisi.";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const { username, password } = parsed.data;

    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        name: true,
        username: true,
        passwordHash: true,
        role: true,
        divisionId: true,
        divisiAkses: true,
        isActive: true,
        division: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { error: "Akun Anda sedang dinonaktifkan. Hubungi Leader/SPV." },
        { status: 403 }
      );
    }

    const isPasswordValid = await verifyPassword(password, user.passwordHash);
    if (!isPasswordValid) {
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    if (!(USER_ROLES as readonly string[]).includes(user.role)) {
      return NextResponse.json(
        { error: "Role akun tidak valid. Hubungi administrator." },
        { status: 403 }
      );
    }

    const role = user.role as UserRole;
    const token = await signSessionToken({
      userId: user.id,
      username: user.username,
      name: user.name,
      role,
      divisionId: user.divisionId,
      divisionName: user.division.name,
      divisiAkses: user.divisiAkses,
    });

    const redirectTo = getDefaultRedirectForRole(role);
    const secure = shouldUseSecureCookie(request);

    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role,
        divisionId: user.divisionId,
        divisiAkses: user.divisiAkses,
        isActive: user.isActive,
        division: user.division,
      },
      redirectTo,
    });

    response.cookies.set({
      ...buildSessionCookieOptions(secure),
      value: token,
    });

    return response;
  } catch (error) {
    console.error("[POST /api/auth/login] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan server saat proses login." },
      { status: 500 }
    );
  }
}

