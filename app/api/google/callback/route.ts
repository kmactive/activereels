import { NextResponse, type NextRequest } from "next/server";
import { completeOAuth } from "@/lib/google";

const STATE_COOKIE = "ad_google_state";

/** Google sends the person back here after they approve Drive access. */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  let back = "/";
  const done = (params: Record<string, string>) => {
    const to = new URL(back, url.origin);
    for (const [k, v] of Object.entries(params)) to.searchParams.set(k, v);
    const res = NextResponse.redirect(to);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/google" });
    return res;
  };
  try {
    const saved = JSON.parse(req.cookies.get(STATE_COOKIE)?.value || "{}");
    back = typeof saved.back === "string" ? saved.back : "/";
    if (url.searchParams.get("error")) return done({ drive_error: "Google sign-in was cancelled." });
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    if (!state || !saved.state || state !== saved.state || !code) return done({ drive_error: "That sign-in link expired. Try connecting again." });
    const conn = await completeOAuth(code);
    return done({ drive_connected: conn.id });
  } catch (e) {
    return done({ drive_error: e instanceof Error ? e.message : "Couldn't connect Google Drive." });
  }
}
