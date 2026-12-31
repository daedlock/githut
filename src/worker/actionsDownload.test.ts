import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import app from "./index";

const env = { APP_URL: "https://githut.app" };
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
beforeEach(() => {
  fetchSpy = spyOn(globalThis, "fetch");
});
afterEach(() => fetchSpy.mockRestore());

const get = (path: string, token: string | null = "tok") =>
  app.request(
    `/api/actions/${path}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    env,
  );

test("streams an artifact and keeps the token away from storage", async () => {
  fetchSpy.mockResolvedValueOnce(
    new Response(null, { status: 302, headers: { location: "https://blob.example/sig" } }),
  );
  fetchSpy.mockResolvedValueOnce(new Response("PK"));
  const res = await get("artifacts/42/zip?owner=octo&repo=app");
  expect(res.status).toBe(200);
  expect(res.headers.get("Content-Type")).toBe("application/zip");
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(await res.text()).toBe("PK");
  expect(fetchSpy.mock.calls[0]?.[0]).toBe(
    "https://api.github.com/repos/octo/app/actions/artifacts/42/zip",
  );
  expect(fetchSpy.mock.calls[1]).toEqual(["https://blob.example/sig"]);
});

test("asks for the logs of one attempt", async () => {
  fetchSpy.mockResolvedValueOnce(new Response("PK"));
  expect((await get("runs/7/attempts/2/logs?owner=octo&repo=app")).status).toBe(200);
  expect(fetchSpy.mock.calls[0]?.[0]).toBe(
    "https://api.github.com/repos/octo/app/actions/runs/7/attempts/2/logs",
  );
});

test("says when an archive has expired, and hides upstream glitches behind 502", async () => {
  fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 410 }));
  expect((await get("artifacts/42/zip?owner=octo&repo=app")).status).toBe(410);
  fetchSpy.mockResolvedValueOnce(new Response("", { status: 500 }));
  expect((await get("artifacts/42/zip?owner=octo&repo=app")).status).toBe(502);
});

test("never calls GitHub without a token or with a name that isn't one", async () => {
  expect((await get("artifacts/42/zip?owner=octo&repo=app", null)).status).toBe(401);
  for (const path of [
    "artifacts/4x/zip?owner=octo&repo=app",
    "artifacts/42/zip?owner=octo",
    "artifacts/42/zip?owner=..&repo=app",
    "jobs/42/logs?owner=octo&repo=a%2Fb",
  ])
    expect((await get(path)).status).toBe(400);
  expect(fetchSpy).not.toHaveBeenCalled();
});
