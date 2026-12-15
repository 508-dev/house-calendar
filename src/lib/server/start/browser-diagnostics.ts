import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeader,
  setResponseHeader,
} from "@tanstack/react-start/server";

export const getBrowserDiagnostics = createServerFn({ method: "GET" }).handler(
  async () => {
    const { browserDiagnosticsConfigured } = await import("../sentry");
    setResponseHeader("Cache-Control", "private, no-store");
    return {
      enabled: browserDiagnosticsConfigured(),
      globalPrivacyControl: getRequestHeader("Sec-GPC") === "1",
    };
  },
);
