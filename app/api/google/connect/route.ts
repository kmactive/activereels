import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { oauthStartUrl } from "@/lib/google";
import { fail } from "@/lib/http";

const STATE_COOKIE = "ad_google_state";

/** Start "Connect Google Drive": send the person to Google's consent screen. */
export async function GET(req: Request) {
  try {
    const back = new URL(req.url).searchParams.get("return") || "/";
    const state = crypto.randomBytes(24).toString("base64url");
    const res = NextResponse.redirect(oauthStartUrl(state));
    res.cookies.set(STATE_COOKIE, JSON.stringify({ state, back: back.startsWith("/") && !back.startsWith("//") ? back : "/" }), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/google",
      maxAge: 600,
    });
    return res;
  } catch (e) {
    return fail(e, 500);
  }
}
