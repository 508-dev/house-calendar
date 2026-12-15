import { useCallback, useEffect, useState } from "react";
import {
  type BrowserDiagnostic,
  browserDiagnosticHeader,
  browserDiagnosticsCookie,
  browserDiagnosticsPath,
  hasBrowserDiagnosticsConsent,
} from "@/lib/browser-diagnostics";
import { Button } from "./ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTrigger,
} from "./ui/popover";

function browserPrivacyControl() {
  return (
    (navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl === true
  );
}

export function BrowserDiagnosticsPreferences({
  globalPrivacyControl,
}: {
  globalPrivacyControl: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [browserBlocks, setBrowserBlocks] = useState(false);
  const blocked = globalPrivacyControl || browserBlocks;

  const readPreference = useCallback(() => {
    setBrowserBlocks(browserPrivacyControl());
    setAllowed(hasBrowserDiagnosticsConsent(document.cookie));
  }, []);

  useEffect(() => {
    readPreference();
    setReady(true);
    window.addEventListener("focus", readPreference);
    return () => window.removeEventListener("focus", readPreference);
  }, [readPreference]);

  useEffect(() => {
    if (!allowed || blocked) return;

    const controller = new AbortController();
    const sent = new Set<BrowserDiagnostic>();
    function send(diagnostic: BrowserDiagnostic) {
      if (
        sent.has(diagnostic) ||
        browserPrivacyControl() ||
        !hasBrowserDiagnosticsConsent(document.cookie)
      ) {
        return;
      }

      sent.add(diagnostic);
      void fetch(browserDiagnosticsPath, {
        method: "POST",
        headers: { [browserDiagnosticHeader]: diagnostic },
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      }).catch(() => {});
    }
    const onError = () => send("browser_uncaught_error");
    const onRejection = () => send("browser_unhandled_rejection");
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      controller.abort();
    };
  }, [allowed, blocked]);

  function choose(allow: boolean) {
    // biome-ignore lint/suspicious/noDocumentCookie: Persist the consent choice in browsers without Cookie Store support.
    document.cookie = browserDiagnosticsCookie(
      allow && !blocked && !browserPrivacyControl(),
      window.location.protocol === "https:",
    );
    readPreference();
  }

  return (
    <footer className="mx-auto flex max-w-7xl justify-end px-4 py-4 sm:px-6 lg:px-8">
      <Popover
        onOpenChange={(open) => {
          if (open) readPreference();
        }}
      >
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={!ready}
          >
            Browser diagnostics
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="top"
          sideOffset={8}
          aria-labelledby="browser-diagnostics-title"
          className="w-88 max-w-[calc(100vw_-_2rem)] gap-3 p-4"
        >
          <PopoverHeader className="gap-1">
            <h2
              id="browser-diagnostics-title"
              className="text-base font-semibold"
            >
              Browser diagnostics
            </h2>
            <PopoverDescription>
              Share the type of unexpected browser error to help fix bugs.
              Reports exclude error text, page addresses, and calendar data.
            </PopoverDescription>
          </PopoverHeader>
          <p aria-live="polite" className="text-sm font-medium">
            {blocked
              ? "Off · Global Privacy Control is active"
              : allowed
                ? "On for this browser"
                : "Off for this browser"}
          </p>
          {!blocked && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => choose(false)}>
                {allowed ? "Turn off" : "Decline"}
              </Button>
              {!allowed && (
                <Button variant="outline" onClick={() => choose(true)}>
                  Allow
                </Button>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </footer>
  );
}
