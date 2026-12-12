// Server-only configuration. Every secret comes from environment variables; nothing is committed.
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. Add it in Vercel → Project → Settings → Environment Variables.`);
  return v;
}

export const env = {
  supabaseUrl: () => req("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseServiceKey: () => req("SUPABASE_SERVICE_ROLE_KEY"),
  geminiKey: () => req("GEMINI_API_KEY"),
  serviceAccountJson: () => req("GOOGLE_SERVICE_ACCOUNT_JSON"),
  hasServiceAccount: () => !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
  googleClientId: () => req("GOOGLE_CLIENT_ID"),
  googleClientSecret: () => req("GOOGLE_CLIENT_SECRET"),
  hasGoogleOAuth: () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  /** Fixed public address used for the Google sign-in redirect, e.g. https://activereels.vercel.app */
  appUrl: () =>
    (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, ""),
  appPassword: () => req("APP_PASSWORD"),
  geminiModel: () => process.env.GEMINI_MODEL || "gemini-3.8-flash",
  embedModel: () => process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001",
  // USD per 1M tokens, used only for the cost estimate shown in the app.
  priceIn: () => Number(process.env.GEMINI_PRICE_INPUT_PER_M || "0.50"),
  priceOut: () => Number(process.env.GEMINI_PRICE_OUTPUT_PER_M || "3.00"),
  priceEmbed: () => Number(process.env.GEMINI_PRICE_EMBED_PER_M || "0.15"),
};

export function missingEnv(): string[] {
  const missing = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY", "APP_PASSWORD"].filter((k) => !process.env[k]);
  // Drive access: either "Connect Google Drive" (OAuth, preferred) or the older shared service account.
  if (!env.hasGoogleOAuth() && !env.hasServiceAccount()) {
    if (!process.env.GOOGLE_CLIENT_ID) missing.push("GOOGLE_CLIENT_ID");
    if (!process.env.GOOGLE_CLIENT_SECRET) missing.push("GOOGLE_CLIENT_SECRET");
  }
  return missing;
}
