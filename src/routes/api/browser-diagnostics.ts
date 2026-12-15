import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/browser-diagnostics")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { receiveBrowserDiagnostic } = await import(
          "@/lib/server/browser-diagnostics"
        );
        return receiveBrowserDiagnostic(request);
      },
    },
  },
});
