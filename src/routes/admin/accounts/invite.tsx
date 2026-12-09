import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildRequestUrl } from "@/lib/server/request-url";

export const Route = createFileRoute("/admin/accounts/invite")({
  component: AcceptInvite,
  head: () => ({ meta: [{ title: "Set up admin access" }] }),
  headers: () => ({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  }),
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { "Cache-Control": "no-store" };
        if (
          request.headers.get("Origin") !== buildRequestUrl(request, "/").origin
        ) {
          return Response.json(
            { error: "Open the invitation link from this site." },
            { status: 403, headers },
          );
        }
        const form = await request.formData();
        const password = String(form.get("password") ?? "");
        if (
          password.length < 10 ||
          password.length > 1_024 ||
          password !== form.get("confirmPassword")
        ) {
          return Response.json(
            { error: "Enter matching passwords of 10–1,024 characters." },
            { status: 400, headers },
          );
        }
        const { acceptAdminInvitation } = await import(
          "@/lib/server/auth/accounts"
        );
        const accepted = await acceptAdminInvitation({
          token: String(form.get("token") ?? ""),
          password,
        });
        return accepted
          ? Response.json({ ok: true }, { headers })
          : Response.json(
              {
                error:
                  "This link is invalid, expired, or has already been used. Ask the owner for a new link.",
              },
              { status: 400, headers },
            );
      },
    },
  },
});

function AcceptInvite() {
  const [token, setToken] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);

  useEffect(() => {
    setToken(
      new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "",
    );
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || pending) return;
    const fields = new FormData(event.currentTarget);
    fields.set("token", token);
    setPending(true);
    setError("");
    try {
      const response = await fetch("/admin/accounts/invite", {
        method: "POST",
        body: fields,
      });
      if (!response.ok) {
        setError((await response.json()).error);
        return;
      }
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
      setCreated(true);
    } catch {
      setError("Setup could not be confirmed. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-md px-4 py-12">
      <section className="space-y-4 rounded-2xl border bg-[var(--app-card)] p-6">
        <h1 className="text-2xl font-semibold">Set up admin access</h1>
        {error && (
          <p role="alert" className="text-sm text-[var(--app-danger)]">
            {error}
          </p>
        )}
        {created ? (
          <p role="status">
            Your password is set.{" "}
            <a className="underline" href="/admin/login">
              Sign in to admin
            </a>
          </p>
        ) : token === "" ? (
          <p>
            Open the full invitation link or ask the owner for a fresh link.
          </p>
        ) : (
          <form method="post" onSubmit={submit} className="space-y-4">
            <fieldset disabled={!token || pending} className="space-y-4">
              <label
                htmlFor="invite-password"
                className="block space-y-1 text-sm font-semibold"
              >
                Password
                <Input
                  id="invite-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={1024}
                  required
                />
              </label>
              <label
                htmlFor="invite-confirm-password"
                className="block space-y-1 text-sm font-semibold"
              >
                Confirm password
                <Input
                  id="invite-confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={1024}
                  required
                />
              </label>
              <Button type="submit">Set password</Button>
            </fieldset>
          </form>
        )}
      </section>
    </main>
  );
}
