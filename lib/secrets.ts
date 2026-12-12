import "server-only";
import crypto from "node:crypto";
import { env } from "./env";

// Google refresh tokens are stored encrypted (AES-256-GCM). The key is derived from the
// Google OAuth client secret, so no extra setting is needed. Rotating that secret means reconnecting Drive.
function key() {
  return crypto.createHash("sha256").update(`activedesign-tokens:${env.googleClientSecret()}`).digest();
}

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function unseal(sealed: string): string {
  const [v, iv, tag, enc] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !enc) throw new Error("Unreadable Drive connection. Reconnect Google Drive.");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}
