import { verifySession } from "@/lib/admin-auth";

export const LOGIN_PATH = "/admin/login";

/** Pure decision used by the proxy: "next" (let through) or "login" (redirect to the login page). Locked when unconfigured. */
export function gateDecision(pathname: string, cookie: string | undefined, secret: string | undefined, nowMs = Date.now()): "next" | "login" {
  if (pathname === LOGIN_PATH || pathname === `${LOGIN_PATH}/`) return "next";
  if (pathname !== "/admin" && !pathname.startsWith("/admin/")) return "next";
  return verifySession(cookie, secret, nowMs) ? "next" : "login";
}
