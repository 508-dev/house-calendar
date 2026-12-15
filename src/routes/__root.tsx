import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BrowserDiagnosticsPreferences } from "@/components/browser-diagnostics-preferences";
import { getBrowserDiagnostics } from "@/lib/server/start/browser-diagnostics";
import { cn } from "@/lib/utils";
import appCss from "../app/globals.css?url";

export const Route = createRootRoute({
  component: RootComponent,
  loader: () => getBrowserDiagnostics(),
  head: () => ({
    links: [
      {
        href: appCss,
        rel: "stylesheet",
      },
      {
        href: "https://fonts.googleapis.com",
        rel: "preconnect",
      },
      {
        crossOrigin: "anonymous",
        href: "https://fonts.gstatic.com",
        rel: "preconnect",
      },
      {
        href: "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Space+Grotesk:wght@400;500;600;700&display=swap",
        rel: "stylesheet",
      },
    ],
    meta: [
      { charSet: "utf-8" },
      {
        content: "width=device-width, initial-scale=1",
        name: "viewport",
      },
      {
        title: "House Availability",
      },
      {
        content:
          "Private house occupancy and redacted availability for trusted viewers.",
        name: "description",
      },
    ],
  }),
});

function RootComponent() {
  const diagnostics = Route.useLoaderData();
  return (
    <RootDocument>
      <Outlet />
      {diagnostics?.enabled && (
        <BrowserDiagnosticsPreferences
          globalPrivacyControl={diagnostics.globalPrivacyControl}
        />
      )}
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={cn("font-sans")}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
