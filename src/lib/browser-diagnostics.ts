export const browserDiagnosticsPath = "/api/browser-diagnostics";
export const browserDiagnosticHeader = "X-House-Diagnostic";

const consentCookieName = "house_browser_diagnostics";

export type BrowserDiagnostic =
  | "browser_uncaught_error"
  | "browser_unhandled_rejection";

export function hasBrowserDiagnosticsConsent(cookie: string | null) {
  return (
    cookie
      ?.split(";")
      .some((part) => part.trim() === `${consentCookieName}=v1.allow`) ?? false
  );
}

export function browserDiagnosticsCookie(allow: boolean, secure: boolean) {
  const preference = allow ? "v1.allow" : "v1.decline";
  return `${consentCookieName}=${preference}; Path=/; SameSite=Lax; Max-Age=31536000${secure ? "; Secure" : ""}`;
}
