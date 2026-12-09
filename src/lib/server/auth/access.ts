import { type AppConfig, getDefaultSiteId } from "@/lib/config/config";
import type { AdminAccess } from "./index";

export function canAccessHouse(session: AdminAccess, siteId: string) {
  return (
    session.role === "owner" ||
    session.allHouses ||
    session.siteIds.includes(siteId)
  );
}

export function getAdminHouses(config: AppConfig, session: AdminAccess) {
  return config.sites.filter(({ site }) => canAccessHouse(session, site.id));
}

export function getAdminLanding(config: AppConfig, session: AdminAccess) {
  const sites = getAdminHouses(config, session);
  const preferred = sites.find(
    ({ site }) => site.id === getDefaultSiteId(config),
  );
  const siteId = (preferred ?? sites[0])?.site.id;
  return siteId ? `/admin/${siteId}` : "/admin/accounts/profile";
}
