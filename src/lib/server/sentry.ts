import { randomUUID } from "node:crypto";
import type { BrowserDiagnostic } from "@/lib/browser-diagnostics";

const incidents = {
  stay_rejected: { level: "warning", message: "Calendar stay rejected" },
  calendar_write_failed: {
    level: "error",
    message: "Google Calendar event creation failed",
  },
  calendar_access_denied: {
    level: "error",
    message: "Google Calendar refused the configured calendar",
  },
  calendar_oauth_failed: {
    level: "error",
    message: "Google Calendar authorization failed",
  },
  browser_uncaught_error: {
    level: "error",
    message: "Unhandled house-calendar browser error",
  },
  browser_unhandled_rejection: {
    level: "error",
    message: "Unhandled house-calendar browser rejection",
  },
  server_error: {
    level: "error",
    message: "Unhandled house-calendar server error",
  },
} as const;

type Incident = keyof typeof incidents;

type ServerIncident = Exclude<Incident, BrowserDiagnostic>;

type SentryReason =
  | "room_not_configured"
  | "stay_title_unrecognized"
  | "invalid_stay"
  | "connection_update"
  | "callback"
  | "connection_status"
  | "homepage_access";

function ingestionTarget(dsn: string) {
  if (!URL.canParse(dsn)) return null;
  const url = new URL(dsn);
  const projectPath = url.pathname.match(/^(.*)\/(\d+)\/?$/);
  if (
    !projectPath ||
    !url.username ||
    !["http:", "https:"].includes(url.protocol)
  ) {
    return null;
  }
  const [, prefix, projectId] = projectPath;
  const endpoint = new URL(url.origin);
  endpoint.pathname = `${prefix}/api/${projectId}/envelope/`;
  return { endpoint, key: url.username };
}

export function browserDiagnosticsConfigured() {
  return Boolean(ingestionTarget(process.env.SENTRY_BROWSER_DSN?.trim() ?? ""));
}

export function reportToSentry(
  incident: ServerIncident,
  reason?: SentryReason,
) {
  return sendDiagnostic(process.env.SENTRY_DSN, incident, reason);
}

export function reportBrowserDiagnostic(incident: BrowserDiagnostic) {
  return sendDiagnostic(process.env.SENTRY_BROWSER_DSN, incident);
}

async function sendDiagnostic(
  dsn: string | undefined,
  incident: Incident,
  reason?: SentryReason,
) {
  const target = ingestionTarget(dsn?.trim() ?? "");
  if (!target) return;

  const id = randomUUID().replaceAll("-", "");
  const now = new Date();
  // Only include explicit diagnostic fields. Request metadata, errors and
  // calendar payloads are kept outside this transport.
  const event = {
    event_id: id,
    timestamp: now.getTime() / 1000,
    platform: "javascript",
    logger: "house-calendar",
    environment:
      process.env.SENTRY_ENVIRONMENT?.trim() ||
      (process.env.NODE_ENV === "production" ? "production" : "development"),
    ...incidents[incident],
    fingerprint: reason ? [incident, reason] : [incident],
    tags: { incident, reason },
  };
  const body = [
    JSON.stringify({ event_id: id, sent_at: now.toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
    "",
  ].join("\n");

  try {
    const response = await fetch(target.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${target.key}`,
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(2_000),
    });
    await response.body?.cancel();
    if (!response.ok && response.status !== 429) {
      console.warn("Sentry rejected a report.", {
        incident,
        status: response.status,
      });
    }
  } catch {
    console.warn("Sentry reporting failed.", { incident });
  }
}
