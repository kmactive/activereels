import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionToken } from "./lib/session";

// Simple shared-password gate. Internal tool: no user accounts.
export async function proxy(req: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    // Not configured yet: let the setup page explain what's missing.
    if (req.nextUrl.pathname === "/setup" || req.nextUrl.pathname.startsWith("/api/health")) return NextResponse.next();
    return NextResponse.redirect(new URL("/setup", req.url));
  }
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  if (cookie && cookie === (await sessionToken(password))) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const url = new URL("/login", req.url);
  url.searchParams.set("next", req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|login|setup|api/login|api/health|api/cron).*)"],
};
