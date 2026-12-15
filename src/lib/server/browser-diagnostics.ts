import {
  type BrowserDiagnostic,
  browserDiagnosticHeader,
  browserDiagnosticsPath,
  hasBrowserDiagnosticsConsent,
} from "@/lib/browser-diagnostics";
import { buildRequestUrl } from "./request-url";
import {
  browserDiagnosticsConfigured,
  reportBrowserDiagnostic,
} from "./sentry";

const lastReported = new Map<BrowserDiagnostic, number>();
const reportInterval = 30_000;

async function isEmptyBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return true;

  try {
    return (await reader.read()).done;
  } catch {
    return false;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export async function receiveBrowserDiagnostic(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!browserDiagnosticsConfigured()) {
    return new Response(null, { status: 404, headers });
  }

  const origin = buildRequestUrl(request, browserDiagnosticsPath).origin;
  if (
    request.headers.get("Origin") !== origin ||
    request.headers.get("Sec-Fetch-Site") !== "same-origin" ||
    request.headers.get("Sec-GPC") === "1" ||
    !hasBrowserDiagnosticsConsent(request.headers.get("Cookie"))
  ) {
    return new Response(null, { status: 403, headers });
  }

  const diagnostic = request.headers.get(browserDiagnosticHeader);
  if (
    (diagnostic !== "browser_uncaught_error" &&
      diagnostic !== "browser_unhandled_rejection") ||
    !(await isEmptyBody(request))
  ) {
    return new Response(null, { status: 400, headers });
  }

  // Cap this public endpoint without keeping identifiers or IP addresses.
  const now = Date.now();
  const previous = lastReported.get(diagnostic);
  if (previous === undefined || now - previous >= reportInterval) {
    lastReported.set(diagnostic, now);
    await reportBrowserDiagnostic(diagnostic);
  }

  return new Response(null, { status: 204, headers });
}
