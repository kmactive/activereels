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
  appPassword: () => req("APP_PASSWORD"),
  geminiModel: () => process.env.GEMINI_MODEL || "gemini-3.8-flash",
  embedModel: () => process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001",
  // USD per 1M tokens, used only for the cost estimate shown in the app.
  priceIn: () => Number(process.env.GEMINI_PRICE_INPUT_PER_M || "0.50"),
  priceOut: () => Number(process.env.GEMINI_PRICE_OUTPUT_PER_M || "3.00"),
  priceEmbed: () => Number(process.env.GEMINI_PRICE_EMBED_PER_M || "0.15"),
};

export function missingEnv(): string[] {
  return [
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_SERVICE_ACCOUNT_JSON",
    "APP_PASSWORD",
  ].filter((k) => !process.env[k]);
}
