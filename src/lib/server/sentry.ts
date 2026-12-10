import { randomUUID } from "node:crypto";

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
  server_error: {
    level: "error",
    message: "Unhandled house-calendar server error",
  },
} as const;

type Incident = keyof typeof incidents;

type SentryTags = {
  siteId?: string;
  reason?:
    | "room_not_configured"
    | "stay_title_unrecognized"
    | "invalid_stay"
    | "connection_update"
    | "callback"
    | "connection_status"
    | "homepage_access";
  accommodation?: "room" | "house" | "unassigned";
  stayStatus?: "confirmed" | "tentative";
};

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

export async function reportToSentry(
  incident: Incident,
  tags: SentryTags = {},
) {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;

  const target = ingestionTarget(dsn);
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
    fingerprint: tags.reason ? [incident, tags.reason] : [incident],
    tags: {
      incident,
      site_id: tags.siteId,
      reason: tags.reason,
      accommodation: tags.accommodation,
      stay_status: tags.stayStatus,
    },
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
