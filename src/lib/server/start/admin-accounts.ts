import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeader,
  setResponseHeader,
} from "@tanstack/react-start/server";

export const getManageAdminsData = createServerFn({ method: "GET" }).handler(
  async () => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { getCurrentAdminSession } = await import("@/lib/server/auth");
    const session = await getCurrentAdminSession(getRequestHeader("cookie"));
    if (!session) return { kind: "login" as const };
    if (session.role !== "owner") return { kind: "not-found" as const };

    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { getManagedAdminAccounts } = await import(
      "@/lib/server/auth/accounts"
    );
    const [config, accounts] = await Promise.all([
      loadAppConfig(),
      getManagedAdminAccounts(),
    ]);
    return {
      kind: "ready" as const,
      ...accounts,
      sites: config.sites.map(({ site }) => ({
        id: site.id,
        name: site.houseName,
      })),
      now: Date.now(),
    };
  },
);

export const getAdminProfile = createServerFn({ method: "GET" }).handler(
  async () => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { getCurrentAdminSession } = await import("@/lib/server/auth");
    const session = await getCurrentAdminSession(getRequestHeader("cookie"));
    if (!session) return null;

    const { loadAppConfig } = await import("@/lib/server/app-config");
    const { getAdminHouses } = await import("@/lib/server/auth/access");
    return {
      email: session.email,
      hasHouses: getAdminHouses(await loadAppConfig(), session).length > 0,
    };
  },
);
