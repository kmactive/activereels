import { NextResponse } from "next/server";
import { env, missingEnv } from "@/lib/env";

// Says which settings are missing (names only, never values).
export async function GET() {
  const missing = missingEnv();
  let serviceAccountEmail: string | null = null;
  try {
    const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "").trim();
    if (raw) serviceAccountEmail = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")).client_email;
  } catch {
    missing.push("GOOGLE_SERVICE_ACCOUNT_JSON (could not be read: paste the whole JSON file)");
  }
  return NextResponse.json({ ok: missing.length === 0, missing, serviceAccountEmail, driveConnect: env.hasGoogleOAuth(), appUrl: env.appUrl() || null });
}
