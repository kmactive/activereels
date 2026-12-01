import "server-only";
import crypto from "node:crypto";
import { env } from "./env";

const READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly"; // read-only on client footage; exports (slice 4) get their own scope
let cached: { token: string; exp: number } | null = null;

export function serviceAccount(): { client_email: string; private_key: string } {
  const raw = env.serviceAccountJson().trim();
  // Accept either raw JSON or base64-encoded JSON.
  const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const sa = JSON.parse(json);
  return { client_email: sa.client_email, private_key: String(sa.private_key).replace(/\\n/g, "\n") };
}

export async function driveToken(): Promise<string> {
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

async function drive(path: string, init?: RequestInit) {
  const token = await driveToken();
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 404)
      throw new Error(
        `Drive can't see that folder. Share it with ${serviceAccount().client_email} (Viewer is enough to index, Editor lets exports save back).`,
      );
    throw new Error(`Drive error ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

/** Pull a folder id out of a Drive link (or accept a bare id). */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/folders\/([a-zA-Z0-9_-]{10,})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(s)) return s;
  return null;
}

export async function getFolder(id: string): Promise<{ id: string; name: string }> {
  return drive(`files/${id}?fields=id,name,mimeType&supportsAllDrives=true`);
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

const FOLDER = "application/vnd.google-apps.folder";
const SKIP_FOLDERS = /^activedesign exports$/i;

/** Recursively list every video under a folder (read-only). */
export async function listVideos(rootId: string): Promise<DriveVideo[]> {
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
