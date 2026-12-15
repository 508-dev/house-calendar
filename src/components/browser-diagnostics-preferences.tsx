import { useEffect, useState } from "react";
import {
  type BrowserDiagnostic,
  browserDiagnosticHeader,
  browserDiagnosticsCookie,
  browserDiagnosticsPath,
  hasBrowserDiagnosticsConsent,
} from "@/lib/browser-diagnostics";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";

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

  function readPreference() {
    setBrowserBlocks(browserPrivacyControl());
    setAllowed(hasBrowserDiagnosticsConsent(document.cookie));
  }

  useEffect(() => {
    readPreference();
    setReady(true);
    window.addEventListener("focus", readPreference);
    return () => window.removeEventListener("focus", readPreference);
  }, []);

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
    document.cookie = browserDiagnosticsCookie(
      allow && !blocked && !browserPrivacyControl(),
      window.location.protocol === "https:",
    );
    readPreference();
  }

  return (
    <footer className="mx-auto flex max-w-7xl justify-end px-4 py-4 sm:px-6 lg:px-8">
      <Dialog
        onOpenChange={(open) => {
          if (open) readPreference();
        }}
      >
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={!ready}
          >
            Browser diagnostics
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader className="pr-6">
            <DialogTitle>Browser diagnostics</DialogTitle>
            <DialogDescription>
              Share the type of unexpected browser error to help fix bugs.
              Reports exclude error text, page addresses, and calendar data.
            </DialogDescription>
          </DialogHeader>
          <p aria-live="polite" className="text-sm font-medium">
            {blocked
              ? "Off · Global Privacy Control is active"
              : allowed
                ? "On for this browser"
                : "Off for this browser"}
          </p>
          {!blocked && (
            <DialogFooter>
              <Button
                variant={allowed ? "default" : "outline"}
                onClick={() => choose(false)}
              >
                {allowed ? "Turn off" : "Decline"}
              </Button>
              {!allowed && <Button onClick={() => choose(true)}>Allow</Button>}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </footer>
  );
}
