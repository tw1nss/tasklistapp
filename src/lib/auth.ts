import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";
import {
  isAdminRole,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  USER_ROLES,
  type SessionPayload,
  type UserRole,
} from "@/lib/constants";

const JWT_ALGORITHM = "HS256";

function getJwtSecretBytes(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error(
      "JWT_SECRET belum diatur atau terlalu pendek (minimal 16 karakter) di .env"
    );
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  payload: SessionPayload
): Promise<string> {
  return new SignJWT({
    userId: payload.userId,
    username: payload.username,
    name: payload.name,
    role: payload.role,
    divisionId: payload.divisionId,
    divisionName: payload.divisionName,
    divisiAkses: payload.divisiAkses,
  })
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecretBytes());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(), {
      algorithms: [JWT_ALGORITHM],
    });

    const role = payload.role;
    if (
      typeof payload.userId !== "string" ||
      typeof payload.username !== "string" ||
      typeof payload.name !== "string" ||
      typeof role !== "string" ||
      !(USER_ROLES as readonly string[]).includes(role) ||
      typeof payload.divisionId !== "string" ||
      typeof payload.divisionName !== "string"
    ) {
      return null;
    }

    return {
      userId: payload.userId,
      username: payload.username,
      name: payload.name,
      role: role as UserRole,
      divisionId: payload.divisionId,
      divisionName: payload.divisionName,
      divisiAkses:
        typeof payload.divisiAkses === "string" ? payload.divisiAkses : null,
    };
  } catch {
    return null;
  }
}

function getCfVisitorScheme(headers: Headers): string | null {
  const raw = headers.get("cf-visitor");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { scheme?: unknown };
    return typeof parsed?.scheme === "string"
      ? parsed.scheme.trim().toLowerCase()
      : null;
  } catch {
    return raw.toLowerCase().includes("https") ? "https" : null;
  }
}

export function shouldUseSecureCookie(request: {
  headers: Headers;
  url: string;
}): boolean {
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (forwardedProto === "https") {
    return true;
  }

  const cfScheme = getCfVisitorScheme(request.headers);
  if (cfScheme === "https") {
    return true;
  }

  if (forwardedProto === "http") {
    return false;
  }

  try {
    const parsedUrl = new URL(request.url);
    if (parsedUrl.protocol === "https:") {
      return true;
    }
  } catch {
    // Abaikan jika URL tidak valid
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").trim().toLowerCase();
  if (appUrl.startsWith("https://")) {
    return true;
  }

  return false;
}

export function buildSessionCookieOptions(secure: boolean) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function buildClearSessionCookieOptions(secure: boolean) {
  return {
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 0,
  };
}

export function getDefaultRedirectForRole(role: UserRole): string {
  return isAdminRole(role) ? "/dashboard" : "/my-tasks";
}
