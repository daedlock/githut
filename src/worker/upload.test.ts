import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import app from "./index";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
type Stored = { body: ArrayBuffer | string; httpMetadata?: { contentType?: string } };
let stored: Map<string, Stored>;
let env: { APP_URL: string; UPLOADS: unknown };
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
  stored = new Map();
  env = {
    APP_URL: "https://githut.app",
    UPLOADS: {
      put: async (key: string, body: ArrayBuffer, options: Omit<Stored, "body">) =>
        stored.set(key, { body, ...options }),
      get: async (key: string) => stored.get(key) ?? null,
    },
  };
  fetchSpy = spyOn(globalThis, "fetch");
});
afterEach(() => fetchSpy.mockRestore());

const upload = (body: BodyInit, type = "image/png") =>
  app.request(
    "/api/upload",
    { method: "POST", headers: { Authorization: "Bearer tok", "Content-Type": type }, body },
    env,
  );

describe("uploads", () => {
  test("stores an image for a token GitHub accepts", async () => {
    fetchSpy.mockResolvedValueOnce(Response.json({ login: "octocat" }));
    const res = await upload(PNG);
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    expect(url).toMatch(/^https:\/\/githut\.app\/api\/uploads\/\d+-[0-9a-f-]{36}\.png$/);
    expect([...stored.values()][0]?.httpMetadata?.contentType).toBe("image/png");
  });

  test("refuses a token GitHub rejects, and tells an outage apart", async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await upload(PNG)).status).toBe(401);
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect((await upload(PNG)).status).toBe(502);
    expect(stored.size).toBe(0);
  });

  test("refuses SVG, and markup claiming to be a PNG", async () => {
    expect((await upload("<svg/>", "image/svg+xml")).status).toBe(400);
    fetchSpy.mockResolvedValueOnce(Response.json({ login: "octocat" }));
    expect((await upload("<svg onload=alert(1)>")).status).toBe(400);
    expect(stored.size).toBe(0);
  });

  test("an SVG stored earlier downloads and can't run scripts", async () => {
    stored.set("old.svg", { body: "<svg/>", httpMetadata: { contentType: "image/svg+xml" } });
    const res = await app.request("/api/uploads/old.svg", {}, env);
    expect(res.headers.get("Content-Disposition")).toBe("attachment");
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  test("images open inline, sandboxed", async () => {
    stored.set("a.png", { body: "x", httpMetadata: { contentType: "image/png" } });
    const res = await app.request("/api/uploads/a.png", {}, env);
    expect(res.headers.get("Content-Disposition")).toBeNull();
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
  });
});

test("every response carries the security headers", async () => {
  const res = await app.request("/api/health");
  expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(await res.json()).toMatchObject({ ok: true });
});
