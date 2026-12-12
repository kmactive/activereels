"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed } from "lucide-react";
import { Logo } from "@/components/TopBar";

export default function Setup() {
  const [h, setH] = useState<{ ok: boolean; missing: string[]; serviceAccountEmail: string | null; appUrl: string | null } | null>(null);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setH);
  }, []);
  const all = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY", "APP_PASSWORD", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
  return (
    <div className="max-w-xl mx-auto py-16 space-y-6">
      <Logo />
      <div className="panel p-8 space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">Almost ready</h1>
        <p className="muted text-sm">
          ActiveDesign needs a few keys. Add them in Vercel → this project → Settings → Environment Variables, then redeploy.
        </p>
        <ul className="space-y-2">
          {all.map((k) => {
            const missing = h?.missing.some((m) => m.startsWith(k));
            return (
              <li key={k} className="flex items-center gap-3 text-sm">
                {h && !missing ? <CheckCircle2 className="size-4 text-teal-glow" /> : <CircleDashed className="size-4 muted" />}
                <code>{k}</code>
              </li>
            );
          })}
        </ul>
        <p className="text-xs muted">
          For &quot;Connect Google Drive&quot;, add this redirect address to your Google OAuth client:{" "}
          <code className="select-all">{(h?.appUrl || "https://YOUR-APP-ADDRESS") + "/api/google/callback"}</code>
        </p>
        {h?.ok && <a className="btn btn-primary" href="/login">Continue to sign in</a>}
      </div>
    </div>
  );
}
