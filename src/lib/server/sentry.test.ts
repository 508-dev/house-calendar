import { afterEach, expect, mock, test } from "bun:test";
import { reportToSentry } from "./sentry";

const originalFetch = globalThis.fetch;
const originalDsn = process.env.SENTRY_DSN;
const originalEnvironment = process.env.SENTRY_ENVIRONMENT;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of [
    ["SENTRY_DSN", originalDsn],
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

  const tags = {
    siteId: "tokyo",
    reason: "room_not_configured",
    accommodation: "room",
    stayStatus: "tentative",
    privateNote: "Guest name, title and date",
  } as const;
  await reportToSentry("stay_rejected", tags);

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
    tags: {
      incident: "stay_rejected",
      site_id: "tokyo",
      reason: "room_not_configured",
      accommodation: "room",
      stay_status: "tentative",
    },
  });
  expect(String(init.body)).not.toContain(tags.privateNote);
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
