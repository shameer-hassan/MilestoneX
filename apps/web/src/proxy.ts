// Next.js 16 renamed `middleware.ts` to `proxy.ts` (same behaviour). Protects /admin (except /admin/login).
import { NextResponse, type NextRequest } from "next/server";
import { gateDecision, LOGIN_PATH } from "@/lib/admin-gate";
import { SESSION_COOKIE } from "@/lib/admin-auth";

export function proxy(request: NextRequest) {
  const decision = gateDecision(request.nextUrl.pathname, request.cookies.get(SESSION_COOKIE)?.value, process.env.ADMIN_SESSION_SECRET);
  if (decision === "login") return NextResponse.redirect(new URL(LOGIN_PATH, request.url));
  return NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
