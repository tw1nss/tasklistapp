import { NextRequest, NextResponse } from "next/server";
import {
  buildClearSessionCookieOptions,
  shouldUseSecureCookie,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  const secure = shouldUseSecureCookie(request);
  const response = NextResponse.json({ success: true });
  response.cookies.set(buildClearSessionCookieOptions(secure));
  return response;
}

