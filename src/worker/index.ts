import { type Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { Env } from "./env";
import { fetchGitHubMeta, githubPathFor, injectMeta, isLinkPreviewBot } from "./og";
import { previewOrigin } from "./previewAuth";

const OAUTH_SCOPES = "repo read:user read:org project";
const STATE_TTL_MS = 10 * 60 * 1000;

const app = new Hono<{ Bindings: Env }>();

// Every response, whichever route made it. The page's own script policy is a
// <meta> tag written at build time (see vite.config.ts), where the inline
// scripts' hashes are known.
app.use("*", async (c, next) => {
  await next();
  const res = new Response(c.res.body, c.res);
  const defaults: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Strict-Transport-Security": "max-age=31536000",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  for (const [name, value] of Object.entries(defaults)) {
    if (!res.headers.has(name)) res.headers.set(name, value);
  }
  c.res = res;
});

app.get("/api/health", (c) => c.json({ ok: true, time: Date.now() }));

app.get("/api/auth/login", async (c) => {
  // Previews can't receive GitHub's redirect, so they sign in through
  // production (APP_URL), which hands the token back (see previewAuth.ts).
  const preview = previewOrigin(c.req.url, c.env.PREVIEW_HOST_SUFFIX);
  if (preview) {
    const hop = new URL("/api/auth/login", c.env.APP_URL);
    hop.searchParams.set("return_to", preview);
    return c.redirect(hop.toString(), 302);
  }
  const returnTo = previewOrigin(c.req.query("return_to"), c.env.PREVIEW_HOST_SUFFIX);
  const state = await signState(c.env.OAUTH_STATE_SECRET, returnTo);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", c.env.GITHUB_CLIENT_ID);
  url.searchParams.set("scope", OAUTH_SCOPES);
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_uri", `${c.env.APP_URL}/api/auth/callback`);
  return c.redirect(url.toString(), 302);
});

app.get("/api/auth/callback", async (c) => {
  const state = c.req.query("state");
  const code = c.req.query("code");
  const error = c.req.query("error");

  const verified = state ? await verifyState(state, c.env.OAUTH_STATE_SECRET) : null;
  // Where the user started: a PR preview, or this app. Re-checked here in case
  // the allowed preview hosts changed since the login began.
  const home =
    previewOrigin(verified?.returnTo ?? undefined, c.env.PREVIEW_HOST_SUFFIX) ?? c.env.APP_URL;

  if (error) return c.redirect(`${home}/login?error=${encodeURIComponent(error)}`, 302);
  if (!state || !code) return c.redirect(`${home}/login?error=missing_params`, 302);
  if (!verified) return c.redirect(`${c.env.APP_URL}/login?error=bad_state`, 302);

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: c.env.GITHUB_CLIENT_ID,
      client_secret: c.env.GITHUB_CLIENT_SECRET,
      code,
    }),
  });

  if (!tokenRes.ok) {
    return c.redirect(`${home}/login?error=token_exchange_failed`, 302);
  }

  const payload = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (payload.error || !payload.access_token) {
    return c.redirect(
      `${home}/login?error=${encodeURIComponent(payload.error ?? "no_token")}`,
      302,
    );
  }

  return c.redirect(`${home}/#t=${payload.access_token}`, 302);
});

// Redirect to GitHub's app management page so the user can grant/revoke per-org access.
// The existing token immediately reflects any org grants made there — no new token needed.
app.get("/api/auth/manage", (c) => {
  return c.redirect(
    `https://github.com/settings/connections/applications/${c.env.GITHUB_CLIENT_ID}`,
    302,
  );
});

// ─── Image upload (R2) ────────────────────────────────────────────────────
//
// Accepts a binary upload from the browser, stores it in R2, and returns a
// public URL. The token is checked against GitHub before the body is read, so
// only signed-in GitHub users can store files. Max 10MB, raster images only:
// SVG can carry scripts, and uploads share the app's origin.

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const UPLOAD_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/** `null` when GitHub couldn't be asked, which isn't the token's fault. */
async function isGitHubToken(token: string): Promise<boolean | null> {
  try {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "githut/0.1",
      },
    });
    if (res.ok) return true;
    return res.status === 401 ? false : null;
  } catch {
    return null;
  }
}

/** The type the bytes say they are; the request header is only a claim. */
function sniffImageType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

app.post("/api/upload", async (c) => {
  const auth = c.req.header("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) {
    return c.json({ error: "missing_auth" }, 401);
  }
  if (!UPLOAD_TYPES[c.req.header("Content-Type") ?? ""]) {
    return c.json({ error: "unsupported_type", allowed: Object.keys(UPLOAD_TYPES) }, 400);
  }
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_UPLOAD_BYTES) {
    return c.json({ error: "too_large", max: MAX_UPLOAD_BYTES }, 413);
  }
  if (!c.env.UPLOADS) {
    return c.json({ error: "uploads_not_configured" }, 503);
  }

  const known = await isGitHubToken(auth.slice("Bearer ".length));
  if (known === null) return c.json({ error: "github_unavailable" }, 502);
  if (!known) return c.json({ error: "bad_token" }, 401);

  const body = await c.req.arrayBuffer();
  if (body.byteLength > MAX_UPLOAD_BYTES) {
    return c.json({ error: "too_large", max: MAX_UPLOAD_BYTES }, 413);
  }
  const contentType = sniffImageType(new Uint8Array(body, 0, Math.min(16, body.byteLength)));
  if (!contentType) {
    return c.json({ error: "unsupported_type", allowed: Object.keys(UPLOAD_TYPES) }, 400);
  }

  // The whole UUID: the link is the only thing keeping an upload private.
  const key = `${Date.now()}-${crypto.randomUUID()}.${UPLOAD_TYPES[contentType]}`;
  await c.env.UPLOADS.put(key, body, {
    httpMetadata: { contentType },
  });

  // APP_URL is production even on previews, so images in comments posted from
  // a preview outlive the preview.
  const url = `${c.env.APP_URL}/api/uploads/${key}`;
  return c.json({ url }, 201);
});

app.get("/api/uploads/:key", async (c) => {
  const key = c.req.param("key");
  const obj = await c.env.UPLOADS.get(key);
  if (!obj) return c.json({ error: "not_found" }, 404);

  const headers = untrustedMediaHeaders(obj.httpMetadata?.contentType);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
});

/**
 * Bytes someone else wrote, served from the app's origin. An <img> still shows
 * them, but opened as a page they can't run scripts or be sniffed as HTML.
 * Anything that isn't plain media (including SVGs stored before uploads
 * refused them) keeps its type and downloads instead of opening.
 */
function untrustedMediaHeaders(type: string | null | undefined): Headers {
  const contentType = type ?? "application/octet-stream";
  const headers = new Headers({
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
  if (!/^(image\/(?!svg)|video\/|audio\/)/i.test(contentType)) {
    headers.set("Content-Disposition", "attachment");
  }
  return headers;
}

// ─── GitHub image/video proxy ─────────────────────────────────────────────
//
// GitHub's user-attachments URLs return 404 without a session cookie.
// Media elements can't send Authorization headers, so the token comes in a
// SameSite=Strict cookie scoped to this path (see syncMediaCookie). Never in
// the URL: people copy image addresses.

app.get("/api/github-image", async (c) => {
  const token = getCookie(c, "githut_media");
  const url = c.req.query("url");
  if (!url) return c.json({ error: "missing_params" }, 400);
  if (!token) return c.json({ error: "missing_auth" }, 401);

  const ALLOWED_HOSTS = [
    "github.com",
    "private-user-images.githubusercontent.com",
    "user-images.githubusercontent.com",
    "raw.githubusercontent.com",
  ];
  let parsedHost: string;
  try {
    const parsed = new URL(url);
    // The token goes with this request, so never over plain HTTP.
    if (parsed.protocol !== "https:") return c.json({ error: "invalid_url" }, 400);
    parsedHost = parsed.hostname;
  } catch {
    return c.json({ error: "invalid_url" }, 400);
  }
  if (!ALLOWED_HOSTS.some((h) => parsedHost === h || parsedHost.endsWith(`.${h}`))) {
    return c.json({ error: "disallowed_host", host: parsedHost }, 400);
  }

  // Badge SVGs don't support token auth. Detect the pattern and generate
  // a badge from the GitHub API instead.
  const badgeMatch = url.match(
    /github\.com\/([^/]+)\/([^/]+)\/actions\/workflows\/([^/]+)\/badge\.svg/,
  );
  if (badgeMatch) {
    const [, bOwner, bRepo, bWorkflow] = badgeMatch;
    try {
      const apiRes = await fetch(
        `https://api.github.com/repos/${bOwner}/${bRepo}/actions/workflows/${bWorkflow}/runs?per_page=1&status=completed`,
        {
          headers: {
            Authorization: `token ${token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "githut/0.1",
          },
        },
      );
      let status = "unknown";
      let color = "#8b8a85";
      if (apiRes.ok) {
        const data = (await apiRes.json()) as {
          workflow_runs?: Array<{ conclusion: string | null }>;
        };
        const conclusion = data.workflow_runs?.[0]?.conclusion ?? "unknown";
        if (conclusion === "success") {
          status = "passing";
          color = "#22863a";
        } else if (conclusion === "failure") {
          status = "failing";
          color = "#cb2431";
        } else if (conclusion === "cancelled") {
          status = "cancelled";
          color = "#8b8a85";
        } else {
          status = conclusion;
          color = "#dbab09";
        }
      }
      const label = (bWorkflow as string).replace(/\.yml$|\.yaml$/i, "");
      const svg = renderBadgeSvg(label, status, color);
      return new Response(svg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml",
          "Cache-Control": "private, max-age=120",
          // The next account on this browser must not get this one's copy.
          Vary: "Cookie",
        },
      });
    } catch {
      // Fall through to normal fetch on error
    }
  }

  // Step 1: hit GitHub with token auth to get the 302 → signed S3 URL.
  // Must NOT auto-follow — S3 rejects the Authorization header.
  const range = c.req.header("Range");
  const rangeHeaders: Record<string, string> = range ? { Range: range } : {};
  const gh = await fetch(url, {
    redirect: "manual",
    headers: {
      Authorization: `token ${token}`,
      Accept: "application/octet-stream",
      "User-Agent": "githut/0.1",
      ...rangeHeaders,
    },
  });

  if ([301, 302, 303, 307, 308].includes(gh.status)) {
    const location = gh.headers.get("location");
    if (!location) return new Response(null, { status: 502 });

    // Step 2: fetch the signed S3 URL WITHOUT auth headers.
    const asset = await fetch(location, { headers: rangeHeaders });
    return githubAssetResponse(asset);
  }

  // Some assets return the body inline (small files, public repos).
  return githubAssetResponse(gh);
});

function githubAssetResponse(asset: Response): Response {
  const headers = untrustedMediaHeaders(asset.headers.get("Content-Type"));
  headers.set("Cache-Control", "private, max-age=300");
  headers.set("Vary", "Cookie");
  // Preserve 206/416 and range metadata so native players can seek without
  // downloading the entire recording. Stream the body without buffering it.
  for (const name of ["Accept-Ranges", "Content-Range", "Content-Length"]) {
    const value = asset.headers.get(name);
    if (value && (asset.ok || name === "Content-Range")) headers.set(name, value);
  }
  return new Response(asset.ok ? asset.body : null, { status: asset.status, headers });
}

// ─── Actions downloads ─────────────────────────────────────────────────────
//
// GitHub answers job logs, run logs and artifacts with a 302 to a short-lived
// storage URL that doesn't serve CORS, so the browser can't fetch them
// directly. These routes use the caller's token server-side, follow the
// redirect, and stream the bytes back. The token never lives in the Worker; we
// just forward it verbatim.

type DownloadContext = Context<{ Bindings: Env }>;

async function proxyActionsDownload(
  c: DownloadContext,
  ids: (string | undefined)[],
  path: string,
  contentType: string,
): Promise<Response> {
  const auth = c.req.header("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return c.json({ error: "missing_auth" }, 401);
  const owner = c.req.query("owner");
  const repo = c.req.query("repo");
  const named = (name: string | undefined): name is string =>
    !!name && /^[\w.-]+$/.test(name) && !/^\.+$/.test(name);
  if (!named(owner) || !named(repo) || !ids.every((id) => id && /^\d+$/.test(id)))
    return c.json({ error: "bad_params" }, 400);

  const file = (body: ReadableStream | null) =>
    new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": allowedOrigin(c.req.header("Origin"), c.env),
      },
    });

  // Step 1: hit GitHub with the user's token. DO NOT auto-follow: forwarding
  // the Authorization header to storage causes 400 "invalid header". We handle
  // the redirect manually and drop auth for the blob fetch.
  const gh = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/${path}`, {
    redirect: "manual",
    headers: {
      Authorization: auth,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "githut/0.1",
    },
  });

  // Step 2: follow the redirect ourselves to the signed URL, WITHOUT auth.
  if (gh.status === 302 || gh.status === 301) {
    const location = gh.headers.get("location");
    if (!location) return c.json({ error: "no_redirect_target" }, 502);

    let blob: Response;
    try {
      blob = await fetch(location);
    } catch (err) {
      return c.json(
        { error: "blob_fetch_threw", detail: err instanceof Error ? err.message : String(err) },
        502,
      );
    }
    if (blob.ok) return file(blob.body);

    // Pass the storage status through verbatim. Squashing to 502 hides real
    // diagnostics: 404 = blob not yet written, 410 = archive expired,
    // 403 = signature problem, 5xx = transient storage error. Each needs
    // a different UX path; the client decides.
    const detail = await blob.text().catch(() => "");
    return c.json(
      { error: "blob_error", status: blob.status, detail: detail.slice(0, 500) },
      // Hono's status type only accepts known HTTP codes; 4xx/5xx are
      // always safe here because `blob.ok` is false.
      blob.status as 400 | 401 | 403 | 404 | 410 | 500 | 502 | 503 | 504,
    );
  }

  // Some edge cases return the body inline (small logs, specific endpoints).
  if (gh.ok) return file(gh.body);

  // GitHub error (non-redirect, non-2xx): surface the statuses clients act on
  // (410 = expired). Anything else becomes 502 since it's an upstream glitch.
  const bodyText = await gh.text().catch(() => "");
  return c.json(
    { error: "github_error", status: gh.status, detail: bodyText.slice(0, 200) },
    gh.status === 401 || gh.status === 403 || gh.status === 404 || gh.status === 410
      ? gh.status
      : 502,
  );
}

app.get("/api/actions/jobs/:jobId/logs", (c) => {
  const id = c.req.param("jobId");
  return proxyActionsDownload(c, [id], `jobs/${id}/logs`, "text/plain; charset=utf-8");
});

app.get("/api/actions/artifacts/:artifactId/zip", (c) => {
  const id = c.req.param("artifactId");
  return proxyActionsDownload(c, [id], `artifacts/${id}/zip`, "application/zip");
});

app.get("/api/actions/runs/:runId/attempts/:attempt/logs", (c) => {
  const { runId, attempt } = c.req.param();
  return proxyActionsDownload(
    c,
    [runId, attempt],
    `runs/${runId}/attempts/${attempt}/logs`,
    "application/zip",
  );
});

// Link-preview crawlers get GitHub's OG tags for the matching page; everyone
// else gets the plain SPA shell straight from assets.
app.get("*", async (c) => {
  const url = new URL(c.req.url);
  const githubPath = isLinkPreviewBot(c.req.header("User-Agent")) ? githubPathFor(url) : null;
  if (!githubPath) return c.env.ASSETS.fetch(c.req.raw);

  const [shell, meta] = await Promise.all([
    c.env.ASSETS.fetch(new Request(new URL("/", url), { headers: { Accept: "text/html" } })),
    fetchGitHubMeta(githubPath, c.executionCtx),
  ]);
  if (!meta || !shell.ok) return c.env.ASSETS.fetch(c.req.raw);
  return injectMeta(shell, meta, `${c.env.APP_URL}${url.pathname}${url.search}`);
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;

const encoder = new TextEncoder();

async function hmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function b64url(bytes: Uint8Array) {
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? 0 : 4 - (s.length % 4);
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Production, or the preview the request came from. */
function allowedOrigin(origin: string | undefined, env: Env): string {
  return previewOrigin(origin, env.PREVIEW_HOST_SUFFIX) ?? env.APP_URL;
}

/** `nonce.issued.returnTo.sig` — returnTo is the preview origin, or empty. */
async function signState(secret: string, returnTo: string | null): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(16));
  const issued = Date.now();
  const payload = `${b64url(nonce)}.${issued}.${b64url(encoder.encode(returnTo ?? ""))}`;
  const key = await hmacKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return `${payload}.${b64url(sig)}`;
}

async function verifyState(
  token: string,
  secret: string,
): Promise<{ returnTo: string | null } | null> {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [nonceB64, issuedStr, returnB64, sigB64] = parts as [string, string, string, string];
  const issued = Number(issuedStr);
  if (!Number.isFinite(issued) || Date.now() - issued > STATE_TTL_MS) return null;
  const key = await hmacKey(secret);
  const sig = b64urlDecode(sigB64);
  const sigBuffer = new ArrayBuffer(sig.byteLength);
  new Uint8Array(sigBuffer).set(sig);
  const ok = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBuffer,
    encoder.encode(`${nonceB64}.${issuedStr}.${returnB64}`),
  );
  if (!ok) return null;
  const returnTo = new TextDecoder().decode(b64urlDecode(returnB64));
  return { returnTo: returnTo || null };
}

function renderBadgeSvg(label: string, status: string, color: string): string {
  const labelW = label.length * 6.5 + 12;
  const statusW = status.length * 6.5 + 12;
  const totalW = labelW + statusW;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img">
  <linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
  <clipPath id="r"><rect width="${totalW}" height="20" rx="3" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelW}" height="20" fill="#555"/>
    <rect x="${labelW}" width="${statusW}" height="20" fill="${color}"/>
    <rect width="${totalW}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${labelW / 2}" y="14">${escapeXml(label)}</text>
    <text x="${labelW + statusW / 2}" y="14">${escapeXml(status)}</text>
  </g>
</svg>`;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
