import { definePlugin } from "nitro";
import { reportToSentry } from "./sentry";

export default definePlugin((app) => {
  const reported = new WeakSet<object>();
  app.hooks.hook("error", (error, { event }) => {
    const status =
      typeof error === "object" && error
        ? "statusCode" in error
          ? error.statusCode
          : "status" in error
            ? error.status
            : undefined
        : undefined;
    if (typeof status === "number" && status < 500) return;
    if (event) {
      if (reported.has(event)) return;
      reported.add(event);
    }
    void reportToSentry("server_error");
  });
  app.hooks.hook("response", (response, event) => {
    // TanStack Start can turn an internal error into a 500 response before
    // it reaches Nitro's error hook.
    if (response.status === 500 && !reported.has(event)) {
      reported.add(event);
      void reportToSentry("server_error");
    }
  });
});
