import { expect, test } from "bun:test";
import { appConfigSchema } from "@/lib/config/config";
import example from "../../../../config/config.example.json";
import { canAccessHouse, getAdminHouses, getAdminLanding } from "./access";
import type { AdminAccess } from "./index";

const config = appConfigSchema.parse(example);
const grant: AdminAccess = {
  role: "house_admin",
  siteIds: ["taiwan"],
  allHouses: false,
};

test("a restricted admin lands on their first granted, active house", () => {
  expect(canAccessHouse(grant, "tokyo")).toBe(false);
  expect(getAdminLanding(config, grant)).toBe("/admin/taiwan");
  expect(getAdminLanding(config, { ...grant, siteIds: ["removed"] })).toBe(
    "/admin/accounts/profile",
  );
});

test("All houses and Owner grants include houses added to the config", () => {
  const added = {
    ...config.sites[0],
    site: { ...config.sites[0].site, id: "new-house" },
  };
  const updated = { ...config, sites: [...config.sites, added] };
  for (const access of [
    { ...grant, allHouses: true },
    { ...grant, role: "owner" as const },
  ]) {
    expect(getAdminHouses(updated, access)).toContain(added);
    expect(getAdminLanding(updated, access)).toBe("/admin/tokyo");
  }
  expect(getAdminHouses(updated, grant)).toEqual([config.sites[1]]);
});
