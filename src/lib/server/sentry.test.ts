import { afterEach, expect, mock, test } from "bun:test";
import { receiveBrowserDiagnostic } from "./browser-diagnostics";
import { reportToSentry } from "./sentry";

const originalFetch = globalThis.fetch;
const originalDsn = process.env.SENTRY_DSN;
const originalBrowserDsn = process.env.SENTRY_BROWSER_DSN;
const originalEnvironment = process.env.SENTRY_ENVIRONMENT;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of [
    ["SENTRY_DSN", originalDsn],
    ["SENTRY_BROWSER_DSN", originalBrowserDsn],
    ["SENTRY_ENVIRONMENT", originalEnvironment],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("posts a Sentry envelope with only allowlisted metadata to the configured host", async () => {
  process.env.SENTRY_DSN = "https://fixture-key@sentry.example.test/sentry/17";
  process.env.SENTRY_ENVIRONMENT = "preview";
  const send = mock(
    async (_url: URL, _init: RequestInit) =>
      new Response(null, { status: 200 }),
  );
  globalThis.fetch = send as unknown as typeof fetch;

  await reportToSentry("stay_rejected", "room_not_configured");

  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0];
  expect(url.href).toBe("https://sentry.example.test/sentry/api/17/envelope/");
  expect(init.redirect).toBe("error");
  expect(new Headers(init.headers).get("x-sentry-auth")).toBe(
    "Sentry sentry_version=7, sentry_key=fixture-key",
  );
  const [header, item, payload] = String(init.body)
    .split("\n")
    .map((line) => (line ? JSON.parse(line) : undefined));
  expect(item).toEqual({ type: "event" });
  expect(payload.event_id).toBe(header.event_id);
  expect(payload).toMatchObject({
    environment: "preview",
    level: "warning",
    message: "Calendar stay rejected",
    fingerprint: ["stay_rejected", "room_not_configured"],
  });
  expect(payload.tags).toEqual({
    incident: "stay_rejected",
    reason: "room_not_configured",
  });
  expect(Object.keys(payload).sort()).toEqual([
    "environment",
    "event_id",
    "fingerprint",
    "level",
    "logger",
    "message",
    "platform",
    "tags",
    "timestamp",
  ]);
});

test("skips network requests when monitoring is unset or malformed", async () => {
  const send = mock(async () => new Response());
  globalThis.fetch = send as unknown as typeof fetch;
  for (const dsn of [
    "",
    "https://sentry.example.test/17",
    "https://fixture-key@sentry.example.test/project",
  ]) {
    process.env.SENTRY_DSN = dsn;
    await reportToSentry("server_error");
  }
  expect(send).not.toHaveBeenCalled();
});

function browserRequest(headers: Record<string, string> = {}, body?: string) {
  return new Request(
    "https://house.example.test/api/browser-diagnostics?private-calendar",
    {
      method: "POST",
      headers: {
        Origin: "https://house.example.test",
        "Sec-Fetch-Site": "same-origin",
        "X-House-Diagnostic": "browser_uncaught_error",
        Cookie: "house_browser_diagnostics=v1.allow; session=private-token",
        Referer: "https://house.example.test/private-guest",
        "User-Agent": "private-device",
        "X-Forwarded-For": "192.0.2.25",
        ...headers,
      },
      body,
    },
  );
}

test("browser reporting fails closed for disabled configuration, GPC and invalid requests", async () => {
  const send = mock(async () => new Response());
  globalThis.fetch = send as unknown as typeof fetch;
  process.env.SENTRY_DSN = "https://server-fixture@sentry.example.test/17";
  for (const dsn of ["", "https://sentry.example.test/18"]) {
    process.env.SENTRY_BROWSER_DSN = dsn;
    expect((await receiveBrowserDiagnostic(browserRequest())).status).toBe(404);
  }

  process.env.SENTRY_BROWSER_DSN =
    "https://browser-fixture@sentry.example.test/18";
  const invalidConsentHeaders: Record<string, string>[] = [
    { Cookie: "" },
    { Cookie: "house_browser_diagnostics=v1.decline" },
    { Cookie: "fake=house_browser_diagnostics=v1.allow" },
    { "Sec-GPC": "1" },
    { Origin: "https://elsewhere.example.test" },
    { "Sec-Fetch-Site": "same-site" },
  ];
  for (const headers of invalidConsentHeaders) {
    expect(
      (await receiveBrowserDiagnostic(browserRequest(headers))).status,
    ).toBe(403);
  }
  expect(
    (
      await receiveBrowserDiagnostic(
        browserRequest({ "X-House-Diagnostic": "raw private message" }),
      )
    ).status,
  ).toBe(400);
  expect(
    (await receiveBrowserDiagnostic(browserRequest({}, "raw private body")))
      .status,
  ).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

test("the browser relay publishes only its fixed incident and uses its own project key", async () => {
  process.env.SENTRY_DSN = "https://server-fixture@sentry.example.test/17";
  process.env.SENTRY_BROWSER_DSN =
    "https://browser-fixture@sentry.example.test/18";
  const send = mock(async (_url: URL, _init: RequestInit) => new Response());
  globalThis.fetch = send as unknown as typeof fetch;

  expect((await receiveBrowserDiagnostic(browserRequest())).status).toBe(204);
  expect((await receiveBrowserDiagnostic(browserRequest())).status).toBe(204);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0];
  expect(url.href).toBe("https://sentry.example.test/api/18/envelope/");
  const headers = new Headers(init.headers);
  expect(headers.get("x-sentry-auth")).toBe(
    "Sentry sentry_version=7, sentry_key=browser-fixture",
  );
  expect([...headers.keys()]).toEqual(["content-type", "x-sentry-auth"]);
  expect(String(init.body)).not.toMatch(
    /house\.example|private|192\.0\.2|browser-fixture/,
  );
  const event = JSON.parse(String(init.body).split("\n")[2]);
  expect(event.message).toBe("Unhandled house-calendar browser error");
  expect(event.tags).toEqual({ incident: "browser_uncaught_error" });
  expect(event.fingerprint).toEqual(["browser_uncaught_error"]);
  expect(Object.keys(event).sort()).toEqual([
    "environment",
    "event_id",
    "fingerprint",
    "level",
    "logger",
    "message",
    "platform",
    "tags",
    "timestamp",
  ]);
});
