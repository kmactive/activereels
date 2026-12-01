"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid place-items-center size-8 rounded-xl bg-black/90 dark:bg-white/5 ring-1 ring-teal-glow/40 shadow-glow">
        <svg viewBox="0 0 64 64" className="size-5">
          <path d="M20 46 32 16l12 30" fill="none" stroke="#2ef2d6" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="32" cy="38" r="4" fill="#2ef2d6" />
        </svg>
      </span>
      <span className="font-semibold tracking-tight text-[1.05rem]">
        Active<span className="text-teal-deep dark:text-teal-glow">Design</span>
      </span>
    </span>
  );
}

export function TopBar() {
  const path = usePathname();
  const dark = useSyncExternalStore(
    (cb) => {
      window.addEventListener("ad-theme", cb);
      return () => window.removeEventListener("ad-theme", cb);
    },
    () => document.documentElement.classList.contains("dark"),
    () => true,
  );
  if (path === "/login" || path === "/setup") return null;
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("ad-theme", next ? "dark" : "light");
    window.dispatchEvent(new Event("ad-theme"));
  };
  return (
    <header className="w-full max-w-7xl mx-auto px-5 sm:px-8 py-5 flex items-center justify-between">
      <Link href="/">
        <Logo />
      </Link>
      <div className="flex items-center gap-2">
        <button onClick={toggle} className="btn btn-ghost !p-2.5" aria-label="Toggle light/dark">
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
      </div>
    </header>
  );
}
