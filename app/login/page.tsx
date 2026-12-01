"use client";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/TopBar";
import { api } from "@/lib/api";

export default function Login() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/login", { method: "POST", json: { password } });
      const next = new URLSearchParams(window.location.search).get("next") || "/";
      window.location.href = next.startsWith("/") ? next : "/";
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="min-h-[85vh] grid place-items-center">
      <form onSubmit={submit} className="panel w-full max-w-sm p-8 space-y-6">
        <Logo />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="muted text-sm mt-1">Enter the studio password to continue.</p>
        </div>
        <input className="input" type="password" autoFocus placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <button className="btn btn-primary w-full justify-center" disabled={busy || !password}>
          Enter <ArrowRight className="size-4" />
        </button>
      </form>
    </div>
  );
}
