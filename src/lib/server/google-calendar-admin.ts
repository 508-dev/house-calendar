import type { SiteConfig } from "@/lib/config/config";
import { loadSiteConfig } from "./app-config";
import { getAdminSessionToken, getCurrentAdminSession } from "./auth";
import { canAccessHouse } from "./auth/access";
import {
  claimGoogleOAuthState,
  disconnectGoogleCalendar,
  finishGoogleConnection,
  getGoogleConnectionStatus,
  startGoogleConnection,
} from "./google-calendar-oauth";
import {
  getGoogleOAuthSettings,
  getGoogleWriteTarget,
} from "./google-calendar-settings";
import { reportToSentry } from "./sentry";

function adminRedirect(siteId: string, result: string) {
  return oauthRedirect(
    `/admin/${encodeURIComponent(siteId)}?googleCalendar=${result}`,
  );
}

function oauthRedirect(location: URL | string) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: String(location),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function oauthError(message: string, status: number) {
  return new Response(message, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function getBrowserAdminSession(request: Request) {
  const cookie = request.headers.get("Cookie");
  const session = await getCurrentAdminSession(cookie);
  if (!session) return null;
  return session.role === "owner" ? getAdminSessionToken(cookie) : false;
}

export async function updateGoogleConnection(
  request: Request,
  siteId: string,
  action: "connect" | "disconnect",
) {
  try {
    const sessionToken = await getBrowserAdminSession(request);
    if (sessionToken === false) return oauthError("Not found.", 404);
    if (!sessionToken) return oauthRedirect("/admin/login");
    const settings = getGoogleOAuthSettings();
    if (!settings) return adminRedirect(siteId, "unavailable");
    if (request.headers.get("Origin") !== settings.origin) {
      return oauthError("Open the admin page at its configured address.", 403);
    }
    const site = await loadSiteConfig(siteId);
    if (!site?.googleCalendarWrite) return oauthError("Not found.", 404);
    if (action === "disconnect") {
      const revoked = await disconnectGoogleCalendar(settings);
      return adminRedirect(siteId, revoked ? "disconnected" : "manual_revoke");
    }
    if (!getGoogleWriteTarget(site))
      return adminRedirect(siteId, "unavailable");
    return oauthRedirect(
      await startGoogleConnection(settings, sessionToken, siteId),
    );
  } catch {
    console.error("Google Calendar connection update failed.", {
      siteId,
      action,
    });
    void reportToSentry("calendar_oauth_failed", {
      reason: "connection_update",
    });
    return adminRedirect(siteId, "failed");
  }
}

export async function handleGoogleCalendarCallback(request: Request) {
  let siteId: string | undefined;
  try {
    const sessionToken = await getBrowserAdminSession(request);
    if (sessionToken === false) return oauthError("Not found.", 404);
    if (!sessionToken) return oauthRedirect("/admin/login");
    const settings = getGoogleOAuthSettings();
    if (!settings) return oauthError("Google Calendar is unavailable.", 503);
    const query = new URL(request.url).searchParams;
    const state = query.get("state");
    if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) {
      return oauthError(
        "Invalid Google Calendar authorization. Start again from admin.",
        400,
      );
    }
    const attempt = await claimGoogleOAuthState(state, sessionToken);
    if (!attempt) {
      return oauthError(
        "Google Calendar authorization expired or was already used. Start again from admin.",
        400,
      );
    }
    siteId = attempt.siteId;

    const code = query.get("code");
    if (query.has("error") || !code) return adminRedirect(siteId, "cancelled");

    const site = await loadSiteConfig(siteId);
    const target = site ? getGoogleWriteTarget(site) : null;
    if (!target) return adminRedirect(siteId, "unavailable");

    const result = await finishGoogleConnection(
      settings,
      attempt,
      code,
      target.calendarId,
    );
    return adminRedirect(siteId, result);
  } catch {
    console.error("Google Calendar authorization failed.", { siteId });
    void reportToSentry("calendar_oauth_failed", {
      siteId,
      reason: "callback",
    });
    return siteId
      ? adminRedirect(siteId, "failed")
      : oauthError(
          "Google Calendar authorization failed. Start again from admin.",
          502,
        );
  }
}

export async function getGoogleCalendarAdminData(
  site: SiteConfig,
  isOwner: boolean,
) {
  if (!site.googleCalendarWrite) return null;
  const settings = getGoogleOAuthSettings();
  const target = getGoogleWriteTarget(site);
  if (!settings) return { status: "unavailable" as const };

  try {
    const status = await getGoogleConnectionStatus(settings);
    if (!target) {
      return {
        status: "unavailable" as const,
        canDisconnect: isOwner && status !== "disconnected",
      };
    }
    return {
      status,
      sourceLabel: isOwner ? target.sourceLabel : undefined,
      showViewerNotes: site.calendarDisplay.timedNotes.enabled,
      includesCheckoutDay:
        site.calendarInterpretation.allDayEndDateMode === "checkout_day",
    };
  } catch {
    console.error("Google Calendar connection state could not be loaded.", {
      siteId: site.site.id,
    });
    void reportToSentry("calendar_oauth_failed", {
      siteId: site.site.id,
      reason: "connection_status",
    });
    return { status: "unavailable" as const };
  }
}

export async function getHomepageEventAccess(
  site: SiteConfig,
  cookie: string | null,
) {
  if (!site.googleCalendarWrite || !getAdminSessionToken(cookie)) return null;

  try {
    const session = await getCurrentAdminSession(cookie);
    if (!session || !canAccessHouse(session, site.site.id)) return null;

    const calendar = await getGoogleCalendarAdminData(site, false);
    if (calendar?.status !== "connected") return null;
    return {
      isOwner: session.role === "owner",
      calendar: {
        status: calendar.status,
        includesCheckoutDay: calendar.includesCheckoutDay,
        showViewerNotes: calendar.showViewerNotes,
      },
    };
  } catch {
    console.error("Homepage event access could not be loaded.", {
      siteId: site.site.id,
    });
    void reportToSentry("calendar_oauth_failed", {
      siteId: site.site.id,
      reason: "homepage_access",
    });
    return null;
  }
}
