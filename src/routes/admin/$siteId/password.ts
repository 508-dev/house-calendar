import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/$siteId/password")({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        const { handleAdminPasswordChange } = await import(
          "@/lib/server/auth/password-change"
        );
        return handleAdminPasswordChange(request, params.siteId);
      },
    },
  },
});
