import { NextResponse } from "next/server";

export function fail(e: unknown, status = 500) {
  const message = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  console.error(message);
  return NextResponse.json({ error: message }, { status });
}
export const ok = (data: unknown) => NextResponse.json(data);
