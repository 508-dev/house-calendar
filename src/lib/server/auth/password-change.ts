import { getSiteConfig } from "@/lib/config/config";
import { loadAppConfig } from "../app-config";
import { redirectResponse } from "../redirect-response";
import { buildRequestUrl } from "../request-url";
import { canAccessHouse } from "./access";
import {
  changeAdminPassword,
  clearAdminSessionCookie,
  getAdminSessionToken,
  getCurrentAdminSession,
  setAdminSessionCookie,
} from "./index";

function redirectWithParams(
  request: Request,
  path: string,
  params: Record<string, string>,
) {
  const url = buildRequestUrl(request, path);
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  return redirectResponse(url);
}

export async function handleAdminPasswordChange(
  request: Request,
  siteId?: string,
) {
  const appConfig = await loadAppConfig();
  const cookie = request.headers.get("cookie");
  const session = await getCurrentAdminSession(cookie);
  if (!session) {
    const response = redirectWithParams(request, "/admin/login", {
      error: "Admin session has expired. Sign in again.",
    });
    clearAdminSessionCookie(response);
    return response;
  }
  if (
    siteId &&
    (!canAccessHouse(session, siteId) || !getSiteConfig(appConfig, siteId))
  ) {
    return new Response("Not found", { status: 404 });
  }
  if (request.headers.get("Origin") !== buildRequestUrl(request, "/").origin) {
    return new Response("Forbidden", { status: 403 });
  }

  const destination = siteId ? `/admin/${siteId}` : "/admin/accounts/profile";
  const currentSessionToken = getAdminSessionToken(cookie);

  const formData = await request.formData();
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmNewPassword = String(formData.get("confirmNewPassword") ?? "");

  if (newPassword !== confirmNewPassword) {
    return redirectWithParams(request, destination, {
      passwordError: "New passwords do not match.",
      passwordErrorField: "confirmNewPassword",
    });
  }

  const result = await changeAdminPassword({
    adminSecurity: appConfig.adminSecurity,
    currentPassword: String(formData.get("currentPassword") ?? ""),
    currentSessionToken,
    newPassword,
    request,
  });

  if (!result.ok) {
    if (result.requiresLogin) {
      const response = redirectWithParams(request, "/admin/login", {
        error: result.error,
      });
      clearAdminSessionCookie(response);
      return response;
    }

    return redirectWithParams(request, destination, {
      passwordError: result.error,
      ...(result.passwordErrorField
        ? { passwordErrorField: result.passwordErrorField }
        : {}),
    });
  }

  const response = redirectWithParams(request, destination, {
    passwordMessage:
      "Admin password changed. Other sessions for your account were revoked.",
  });
  setAdminSessionCookie(response, result.session);
  return response;
}
