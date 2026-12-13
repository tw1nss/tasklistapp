import { NextRequest, NextResponse } from "next/server";
import {
  buildClearSessionCookieOptions,
  getDefaultRedirectForRole,
  shouldUseSecureCookie,
  verifySessionToken,
} from "@/lib/auth";
import {
  isAdminRole,
  SESSION_COOKIE_NAME,
} from "@/lib/constants";

function buildPublicRedirectUrl(request: NextRequest, targetPath: string): URL {
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const hostHeader = request.headers.get("host")?.trim();

  const cfVisitor = request.headers.get("cf-visitor") || "";
  const isCfHttps = cfVisitor.toLowerCase().includes("https");

  const proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : isCfHttps
        ? "https"
        : request.nextUrl.protocol.replace(":", "") || "http";

  const host = forwardedHost || hostHeader || request.nextUrl.host;

  if (host) {
    try {
      return new URL(targetPath, `${proto}://${host}`);
    } catch {
      // Fallback ke request.url jika header host tidak valid
    }
  }

  return new URL(targetPath, request.url);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;
  const secure = shouldUseSecureCookie(request);

  const isLoginPage = pathname === "/login";
  const isRootPage = pathname === "/";
  const isDashboardRoute =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isMyTasksRoute =
    pathname === "/my-tasks" || pathname.startsWith("/my-tasks/");

  // Root path: arahkan ke halaman sesuai role atau ke /login
  if (isRootPage) {
    if (session) {
      return NextResponse.redirect(
        buildPublicRedirectUrl(request, getDefaultRedirectForRole(session.role))
      );
    }
    const response = NextResponse.redirect(
      buildPublicRedirectUrl(request, "/login")
    );
    if (token) {
      response.cookies.set(buildClearSessionCookieOptions(secure));
    }
    return response;
  }

  // Halaman /login: jika sudah login, redirect otomatis sesuai role
  if (isLoginPage) {
    if (session) {
      return NextResponse.redirect(
        buildPublicRedirectUrl(request, getDefaultRedirectForRole(session.role))
      );
    }
    if (token) {
      const response = NextResponse.next();
      response.cookies.set(buildClearSessionCookieOptions(secure));
      return response;
    }
    return NextResponse.next();
  }

  // Rute /dashboard/*: khusus LEADER_SPV
  if (isDashboardRoute) {
    if (!session) {
      const response = NextResponse.redirect(
        buildPublicRedirectUrl(request, "/login")
      );
      if (token) {
        response.cookies.set(buildClearSessionCookieOptions(secure));
      }
      return response;
    }

    if (!isAdminRole(session.role)) {
      return NextResponse.redirect(
        buildPublicRedirectUrl(request, "/my-tasks")
      );
    }

    return NextResponse.next();
  }

  // Rute /my-tasks/*: dapat diakses STAFF dan LEADER_SPV
  if (isMyTasksRoute) {
    if (!session) {
      const response = NextResponse.redirect(
        buildPublicRedirectUrl(request, "/login")
      );
      if (token) {
        response.cookies.set(buildClearSessionCookieOptions(secure));
      }
      return response;
    }

    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/dashboard/:path*", "/my-tasks/:path*"],
};
