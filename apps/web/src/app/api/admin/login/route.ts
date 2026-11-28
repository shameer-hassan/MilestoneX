import { NextResponse, type NextRequest } from "next/server";
import {
  FAILURE_DELAY_MS, SESSION_COOKIE, SESSION_TTL_SECONDS, checkCredentials, clearFailures, isBlocked, readAdminConfig, recordFailure, signSession,
} from "@/lib/admin-auth";

const noStore = { "Cache-Control": "no-store" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(request: NextRequest) {
  const cfg = readAdminConfig();
  if (!cfg) return NextResponse.json({ error: "not-configured" }, { status: 503, headers: noStore });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  if (isBlocked(ip)) {
    await sleep(FAILURE_DELAY_MS);
    return NextResponse.json({ error: "too-many-attempts" }, { status: 429, headers: noStore });
  }

  let username = "", password = "";
  try {
    const body = (await request.json()) as { username?: unknown; password?: unknown };
    if (typeof body.username === "string") username = body.username.slice(0, 200);
    if (typeof body.password === "string") password = body.password.slice(0, 200);
  } catch { /* an unreadable body counts as a failed attempt below */ }

  const ok = username !== "" && password !== "" && (await checkCredentials(cfg, username, password));
  if (!ok) {
    recordFailure(ip);
    await sleep(FAILURE_DELAY_MS);
    return NextResponse.json({ error: "invalid" }, { status: 401, headers: noStore });
  }

  clearFailures(ip);
  const token = signSession(cfg.secret);
  if (!token) return NextResponse.json({ error: "not-configured" }, { status: 503, headers: noStore });
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
