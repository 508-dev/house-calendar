import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeader,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { z } from "zod";
import type { AppConfig, SiteConfig } from "@/lib/config/config";

function getCookieHeader(): string | null {
  return getRequestHeader("cookie") ?? null;
}

function buildViewerSiteTabs(appConfig: AppConfig) {
  return appConfig.sites.map((siteConfig: SiteConfig) => ({
    href: `/${siteConfig.site.id}`,
    id: siteConfig.site.id,
    label: siteConfig.site.houseName,
  }));
}

function buildAdminSiteTabs(sites: SiteConfig[]) {
  return sites.map((siteConfig: SiteConfig) => ({
    href: `/admin/${siteConfig.site.id}`,
    id: siteConfig.site.id,
    label: siteConfig.site.houseName,
  }));
}

export const getHomeRedirectData = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getDefaultSiteId } = await import("@/lib/config/config");
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const appConfig = await loadAppConfig();
    return { siteId: getDefaultSiteId(appConfig) };
  },
);

export const getDefaultMetadata = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getDefaultSiteId, getSiteConfig } = await import(
      "@/lib/config/config"
    );
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { buildFallbackMetadata, buildSiteMetadata } = await import(
      "@/lib/site-metadata"
    );
    const appConfig = await loadAppConfig();
    const siteConfig = getSiteConfig(appConfig, getDefaultSiteId(appConfig));
    return siteConfig
      ? buildSiteMetadata(siteConfig.site.branding)
      : buildFallbackMetadata();
  },
);

export const getViewerPageData = createServerFn({ method: "GET" })
  .inputValidator(z.object({ siteId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { configToHouseConfig, getSiteConfig } = await import(
      "@/lib/config/config"
    );
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { loadCalendarData } = await import("@/lib/server/calendar-data");
    const { getViewerAccessState } = await import("@/lib/server/viewer-access");
    const { buildSiteMetadata } = await import("@/lib/site-metadata");
    const appConfig = await loadAppConfig();
    const siteConfig = getSiteConfig(appConfig, data.siteId);

    if (!siteConfig) {
      return { kind: "not-found" as const };
    }

    const viewerAccess = await getViewerAccessState(
      appConfig,
      getCookieHeader(),
    );

    if (!viewerAccess.unlocked) {
      return {
        kind: "locked" as const,
        metadata: buildSiteMetadata(siteConfig.site.branding),
        site: {
          id: siteConfig.site.id,
        },
        viewerAccess,
      };
    }

    const houseConfig = configToHouseConfig(siteConfig);
    const { availability, source, warnings } = await loadCalendarData({
      appConfig,
      houseConfig,
      siteConfig,
    });
    const timedNotes = siteConfig.calendarDisplay.timedNotes;
    const calendarDays = timedNotes.enabled
      ? availability
      : availability.map((day) => ({
          ...day,
          events: day.events.filter((event) => event.allDay),
        }));

    return {
      availability: calendarDays,
      house: {
        name: houseConfig.name,
        timezone: houseConfig.timezone,
      },
      kind: "ready" as const,
      metadata: buildSiteMetadata(siteConfig.site.branding),
      site: {
        id: siteConfig.site.id,
      },
      siteTabs: buildViewerSiteTabs(appConfig),
      source,
      timedNotes,
      warnings,
    };
  });

export const getAdminRedirectData = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getAdminLanding } = await import("@/lib/server/auth/access");
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { getAdminAuthStateForCookieHeader } = await import(
      "@/lib/server/auth"
    );
    const [authState, appConfig] = await Promise.all([
      getAdminAuthStateForCookieHeader(getCookieHeader()),
      loadAppConfig(),
    ]);

    if (!authState.initialized) {
      return { target: "/admin/setup" };
    }

    if (!authState.session) {
      return { target: "/admin/login" };
    }

    return { target: getAdminLanding(appConfig, authState.session) };
  },
);

export const getAdminLoginPageData = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getAdminLanding } = await import("@/lib/server/auth/access");
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { getAdminAuthStateForCookieHeader } = await import(
      "@/lib/server/auth"
    );
    const [authState, appConfig] = await Promise.all([
      getAdminAuthStateForCookieHeader(getCookieHeader()),
      loadAppConfig(),
    ]);

    if (!authState.initialized) {
      return { kind: "redirect" as const, target: "/admin/setup" };
    }

    if (authState.session) {
      return {
        kind: "redirect" as const,
        target: getAdminLanding(appConfig, authState.session),
      };
    }

    const { getAdminLoginChallengeUiConfig } = await import(
      "@/lib/server/auth/login-protection"
    );

    return {
      challenge: getAdminLoginChallengeUiConfig(appConfig.adminSecurity),
      kind: "ready" as const,
    };
  },
);

export const getAdminSetupPageData = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getDefaultSiteId } = await import("@/lib/config/config");
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { getAdminAuthStateForCookieHeader } = await import(
      "@/lib/server/auth"
    );
    const [authState, appConfig] = await Promise.all([
      getAdminAuthStateForCookieHeader(getCookieHeader()),
      loadAppConfig(),
    ]);

    if (authState.initialized) {
      return {
        kind: "redirect" as const,
        target: authState.session
          ? `/admin/${getDefaultSiteId(appConfig)}`
          : "/admin/login",
      };
    }

    return {
      authState: {
        bootstrapCodeReady: authState.bootstrapCodeReady,
        databaseConfigured: authState.databaseConfigured,
      },
      kind: "ready" as const,
    };
  },
);

export const getAdminSitePageData = createServerFn({ method: "GET" })
  .inputValidator(z.object({ siteId: z.string().min(1) }))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { configToHouseConfig, getSiteConfig } = await import(
      "@/lib/config/config"
    );
    const { currentDateInTimeZone } = await import("@/lib/house/date");
    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { getAdminAuthStateForCookieHeader } = await import(
      "@/lib/server/auth"
    );
    const { loadCalendarData } = await import("@/lib/server/calendar-data");
    const [authState, appConfig] = await Promise.all([
      getAdminAuthStateForCookieHeader(getCookieHeader()),
      loadAppConfig(),
    ]);
    const { canAccessHouse, getAdminHouses } = await import(
      "@/lib/server/auth/access"
    );
    const session = authState.session;
    const siteConfig = getSiteConfig(appConfig, data.siteId);

    if (!siteConfig || (session && !canAccessHouse(session, data.siteId))) {
      return { kind: "not-found" as const };
    }

    if (!authState.initialized) {
      return { kind: "redirect" as const, target: "/admin/setup" };
    }

    if (!session) {
      return { kind: "redirect" as const, target: "/admin/login" };
    }

    const houseConfig = configToHouseConfig(siteConfig);
    const { getGoogleCalendarAdminData } = await import(
      "@/lib/server/google-calendar-admin"
    );
    const [calendarData, googleCalendar] = await Promise.all([
      loadCalendarData({ appConfig, houseConfig, siteConfig }),
      getGoogleCalendarAdminData(siteConfig, session.role === "owner"),
    ]);
    const today = currentDateInTimeZone(houseConfig.timezone);
    const isOwner = session.role === "owner";
    const interpretationRows = isOwner
      ? calendarData.eventInterpretations
          .filter((row) => row.raw.endDate >= today)
          .sort((left, right) => {
            const startComparison = left.raw.startDate.localeCompare(
              right.raw.startDate,
            );

            if (startComparison !== 0) {
              return startComparison;
            }

            const endComparison = left.raw.endDate.localeCompare(
              right.raw.endDate,
            );

            if (endComparison !== 0) {
              return endComparison;
            }

            return left.raw.title.localeCompare(right.raw.title);
          })
      : null;

    return {
      authEmail: session.email,
      isOwner,
      calendarData: {
        cacheTtlMinutes: calendarData.cacheTtlMinutes,
        fetchedAt: calendarData.fetchedAt,
        importedEventCount: calendarData.importedEventCount,
        nextRefreshAt: calendarData.nextRefreshAt,
        source: calendarData.source,
        warnings: isOwner ? calendarData.warnings : [],
      },
      googleCalendar,
      stayCalendar:
        googleCalendar?.status === "connected"
          ? {
              complete: calendarData.feedsComplete,
              today,
              days:
                calendarData.source === "ics"
                  ? calendarData.availability.map(
                      ({ date, status, rooms }) => ({
                        date,
                        status,
                        rooms: rooms.map(({ id, status }) => ({ id, status })),
                      }),
                    )
                  : [],
            }
          : null,
      house: {
        timezone: houseConfig.timezone,
        rooms: houseConfig.rooms.map(({ id, name }) => ({ id, name })),
      },
      availability: calendarData.availability.map(
        ({ date, status, rooms }) => ({
          date,
          status,
          rooms: rooms.map(({ id, name, status }) => ({ id, name, status })),
          events: [],
          presence: [],
        }),
      ),
      diagnostics: interpretationRows
        ? {
            houseConfig,
            interpretationRows,
            unknownCount: interpretationRows.filter(
              (row) => row.raw.allDay && row.parsed.type === "unknown",
            ).length,
          }
        : null,
      kind: "ready" as const,
      metadata: {
        title: `${siteConfig.site.branding.title} admin`,
      },
      site: {
        houseName: siteConfig.site.houseName,
        id: siteConfig.site.id,
      },
      siteTabs: buildAdminSiteTabs(getAdminHouses(appConfig, session)),
    };
  });

export async function getAdminSessionForRequest(request: Request) {
  const { getCurrentAdminSession } = await import("@/lib/server/auth");
  return getCurrentAdminSession(request.headers.get("cookie"));
}
