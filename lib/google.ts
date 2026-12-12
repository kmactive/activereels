import "server-only";
import crypto from "node:crypto";
import { env } from "./env";

import { db } from "./supabase";
import { seal, unseal } from "./secrets";

const FOLDER = "application/vnd.google-apps.folder";
const READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly"; // read-only on client footage; exports (slice 4) get their own scope
export const OAUTH_SCOPES = ["openid", "email", READ_SCOPE];
let cached: { token: string; exp: number } | null = null;
const userTokens = new Map<string, { token: string; exp: number }>();

export function serviceAccount(): { client_email: string; private_key: string } {
  const raw = env.serviceAccountJson().trim();
  // Accept either raw JSON or base64-encoded JSON.
  const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const sa = JSON.parse(json);
  return { client_email: sa.client_email, private_key: String(sa.private_key).replace(/\\n/g, "\n") };
}

async function serviceAccountToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const sa = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: sa.client_email,
    scope: READ_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${sig}`,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google sign-in failed: ${data.error_description || data.error || res.status}`);
  cached = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return cached.token;
}

/** Decrypted refresh token for a connected Google account (server only; also handed to the indexer sandbox). */
export async function connectionRefreshToken(connectionId: string): Promise<string> {
  const { data, error } = await db().from("google_connections").select("refresh_token_enc").eq("id", connectionId).single();
  if (error || !data) throw new Error("That Google Drive connection is gone. Reconnect Google Drive.");
  return unseal(data.refresh_token_enc);
}

export async function refreshAccessToken(refreshToken: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: env.googleClientId(),
      client_secret: env.googleClientSecret(),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    if (data.error === "invalid_grant") throw new Error("Google Drive access was removed or expired. Reconnect Google Drive.");
    throw new Error(`Google sign-in failed: ${data.error_description || data.error || res.status}`);
  }
  return { token: data.access_token as string, exp: Date.now() + Number(data.expires_in) * 1000 };
}

/** Access token for a connected account, or the shared service account when no connection is given. */
export async function driveToken(connectionId?: string | null): Promise<string> {
  if (!connectionId) return serviceAccountToken();
  const hit = userTokens.get(connectionId);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const fresh = await refreshAccessToken(await connectionRefreshToken(connectionId));
  userTokens.set(connectionId, fresh);
  return fresh.token;
}

async function drive(path: string, connectionId?: string | null, init?: RequestInit) {
  const token = await driveToken(connectionId);
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 404)
      throw new Error(
        connectionId
          ? "That Google account can't see this folder. Pick a folder it owns or that's shared with it."
          : `Drive can't see that folder. Share it with ${serviceAccount().client_email} (Viewer is enough to index).`,
      );
    throw new Error(`Drive error ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

// ---------- "Connect Google Drive" (OAuth) ----------

export function oauthRedirectUri() {
  const base = env.appUrl();
  if (!base) throw new Error("Set APP_URL in Vercel to the app's address (e.g. https://activereels.vercel.app).");
  return `${base}/api/google/callback`;
}

export function oauthStartUrl(state: string) {
  const p = new URLSearchParams({
    client_id: env.googleClientId(),
    redirect_uri: oauthRedirectUri(),
    response_type: "code",
    scope: OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

/** Finish sign-in: swap the code for tokens and remember the account. Returns the connection id. */
export async function completeOAuth(code: string): Promise<{ id: string; email: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: oauthRedirectUri(),
      client_id: env.googleClientId(),
      client_secret: env.googleClientSecret(),
    }),
  });
  const tok = await res.json();
  if (!res.ok) throw new Error(`Google sign-in failed: ${tok.error_description || tok.error || res.status}`);
  if (!String(tok.scope || "").includes(READ_SCOPE)) throw new Error("Please tick the Google Drive box on the Google screen so we can read the footage.");
  const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json());
  const email = String(who.email || "").toLowerCase();
  if (!email) throw new Error("Google didn't share the account's email.");

  const { data: existing } = await db().from("google_connections").select("id").eq("email", email).maybeSingle();
  if (!tok.refresh_token && !existing) throw new Error("Google didn't grant offline access. Remove ActiveDesign from your Google account's third-party access, then connect again.");
  const row: Record<string, string> = { email, scope: String(tok.scope || ""), updated_at: new Date().toISOString() };
  if (tok.refresh_token) row.refresh_token_enc = seal(tok.refresh_token);
  const { data, error } = existing
    ? await db().from("google_connections").update(row).eq("id", existing.id).select("id,email").single()
    : await db().from("google_connections").insert(row).select("id,email").single();
  if (error) throw error;
  userTokens.set(data.id, { token: tok.access_token, exp: Date.now() + Number(tok.expires_in) * 1000 });
  return data;
}

export type DriveFolder = { id: string; name: string; shared: boolean; modifiedTime?: string; driveId?: string };

/** Folders for the picker: inside a parent, "shared with me", or by name. */
export async function listFolders(connectionId: string, opts: { parent?: string; shared?: boolean; q?: string }): Promise<DriveFolder[]> {
  const clauses = [`mimeType = '${FOLDER}'`, "trashed = false"];
  if (opts.q) clauses.push(`name contains '${opts.q.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
  else if (opts.shared) clauses.push("sharedWithMe = true");
  else clauses.push(`'${(opts.parent || "root").replace(/[^a-zA-Z0-9_-]/g, "")}' in parents`);
  const q = encodeURIComponent(clauses.join(" and "));
  const fields = encodeURIComponent("files(id,name,shared,modifiedTime,driveId)");
  const data = await drive(
    `files?q=${q}&fields=${fields}&pageSize=200&orderBy=${opts.q ? "modifiedTime desc" : "name"}&supportsAllDrives=true&includeItemsFromAllDrives=true${opts.q ? "&corpora=allDrives" : ""}`,
    connectionId,
  );
  return data.files ?? [];
}

/** Pull a folder id out of a Drive link (or accept a bare id). */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/folders\/([a-zA-Z0-9_-]{10,})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(s)) return s;
  return null;
}

export async function getFolder(id: string, connectionId?: string | null): Promise<{ id: string; name: string }> {
  return drive(`files/${id}?fields=id,name,mimeType&supportsAllDrives=true`, connectionId);
}

export type DriveVideo = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  folderPath: string;
  durationMs?: number;
  width?: number;
  height?: number;
};

const SKIP_FOLDERS = /^activedesign exports$/i;

/** Recursively list every video under a folder (read-only). */
export async function listVideos(rootId: string, connectionId?: string | null): Promise<DriveVideo[]> {
  const out: DriveVideo[] = [];
  const queue: { id: string; path: string }[] = [{ id: rootId, path: "" }];
  while (queue.length) {
    const { id, path } = queue.shift()!;
    let pageToken: string | undefined;
    do {
      const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
      const fields = encodeURIComponent(
        "nextPageToken, files(id,name,mimeType,size,videoMediaMetadata(durationMillis,width,height))",
      );
      const data = await drive(
        `files?q=${q}&fields=${fields}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${
          pageToken ? `&pageToken=${pageToken}` : ""
        }`,
        connectionId,
      );
      for (const f of data.files ?? []) {
        if (f.mimeType === FOLDER) {
          if (!SKIP_FOLDERS.test(f.name)) queue.push({ id: f.id, path: path ? `${path}/${f.name}` : f.name });
        } else if (String(f.mimeType).startsWith("video/") || /\.(mp4|mov|mxf|m4v|avi|mts)$/i.test(f.name)) {
          out.push({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            size: f.size,
            folderPath: path,
            durationMs: f.videoMediaMetadata?.durationMillis ? Number(f.videoMediaMetadata.durationMillis) : undefined,
            width: f.videoMediaMetadata?.width,
            height: f.videoMediaMetadata?.height,
          });
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
  }
  return out;
}
