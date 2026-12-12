/**
 * Reading NOS ticket emails from Gmail, in the browser. Google's token client asks the person
 * for read-only Gmail access and hands back a short-lived token (about an hour) that is used
 * right away and never stored: the import only runs while the page is open.
 */

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const DEFAULT_GMAIL_QUERY = '"Cinemas NOS" has:attachment filename:pdf';

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

interface TokenResponse {
  access_token?: string;
  error?: string;
}
interface TokenClient {
  requestAccessToken(opts?: { prompt?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string }) => void;
          }): TokenClient;
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error("gis"));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Opens Google's consent popup; resolves with an access token. Call from a click. */
export async function requestGmailToken(clientId: string): Promise<string> {
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GMAIL_SCOPE,
      callback: (r) => (r.access_token ? resolve(r.access_token) : reject(new Error(r.error ?? "denied"))),
      error_callback: (e) => reject(new Error(e.type)),
    });
    client.requestAccessToken();
  });
}

export class GmailError extends Error {
  constructor(public status: number) {
    super(`gmail ${status}`);
  }
}

async function get<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new GmailError(res.status);
  return res.json() as Promise<T>;
}

/** Ids of every message matching the search (newest first, as Gmail returns them). */
export async function searchMessages(token: string, query: string, max = 1000): Promise<string[]> {
  const ids: string[] = [];
  let page: string | undefined;
  do {
    const qs = new URLSearchParams({ q: query, maxResults: "500" });
    if (page) qs.set("pageToken", page);
    const r = await get<{ messages?: { id: string }[]; nextPageToken?: string }>(token, `/messages?${qs}`);
    ids.push(...(r.messages ?? []).map((x) => x.id));
    page = r.nextPageToken;
  } while (page && ids.length < max);
  return ids.slice(0, max);
}

interface Part {
  filename?: string;
  mimeType?: string;
  body?: { attachmentId?: string; data?: string };
  parts?: Part[];
}

function decode(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The PDF attachments of one message (the ticket and, usually, the invoice). */
export async function messagePdfs(token: string, id: string): Promise<{ name: string; bytes: Uint8Array }[]> {
  const msg = await get<{ payload?: Part }>(token, `/messages/${id}?format=full`);
  const pdfs: Part[] = [];
  const walk = (p?: Part) => {
    if (!p) return;
    const isPdf = p.mimeType === "application/pdf" || /\.pdf$/i.test(p.filename ?? "");
    if (isPdf && (p.body?.attachmentId || p.body?.data)) pdfs.push(p);
    p.parts?.forEach(walk);
  };
  walk(msg.payload);
  return Promise.all(
    pdfs.map(async (p) => {
      const data = p.body!.data ?? (await get<{ data: string }>(token, `/messages/${id}/attachments/${p.body!.attachmentId}`)).data;
      return { name: p.filename || "ticket.pdf", bytes: decode(data) };
    }),
  );
}
