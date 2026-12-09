import {
  createFileRoute,
  notFound,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildRequestUrl } from "@/lib/server/request-url";
import { getManageAdminsData } from "@/lib/server/start/admin-accounts";

export const Route = createFileRoute("/admin/accounts/manage")({
  component: ManageAdmins,
  head: () => ({ meta: [{ title: "Manage admins" }] }),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  loader: async () => {
    const data = await getManageAdminsData();
    if (data.kind === "login") throw redirect({ href: "/admin/login" });
    if (data.kind === "not-found") throw notFound();
    return data;
  },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { "Cache-Control": "no-store" };
        const { getCurrentAdminSession } = await import("@/lib/server/auth");
        const session = await getCurrentAdminSession(
          request.headers.get("cookie"),
        );
        if (!session)
          return Response.json(
            { error: "Sign in again." },
            { status: 401, headers },
          );
        if (session.role !== "owner")
          return Response.json(
            { error: "Not found." },
            { status: 404, headers },
          );
        if (
          request.headers.get("Origin") !== buildRequestUrl(request, "/").origin
        ) {
          return Response.json(
            { error: "Open Manage admins from this site." },
            { status: 403, headers },
          );
        }

        const { manageAdminAccount } = await import(
          "@/lib/server/auth/accounts"
        );
        const result = await manageAdminAccount(await request.formData());
        return Response.json(result, {
          status: result.error ? 400 : 200,
          headers,
        });
      },
    },
  },
});

type House = { id: string; name: string };
type Grants = { allHouses: boolean; siteIds: string[] };

function HouseFields({ sites, grants }: { sites: House[]; grants?: Grants }) {
  const [all, setAll] = useState(grants?.allHouses ?? false);
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-semibold">House access</legend>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="allHouses"
          checked={all}
          onChange={(event) => setAll(event.currentTarget.checked)}
        />
        All houses, including future houses
      </label>
      <div className="flex flex-wrap gap-3">
        {sites.map(({ id, name }) => (
          <label
            key={id}
            className="flex items-center gap-2 text-sm has-disabled:opacity-50"
          >
            <input
              type="checkbox"
              name="siteIds"
              value={id}
              defaultChecked={grants?.siteIds.includes(id)}
              disabled={all}
            />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ManageAdmins() {
  const { admins, invites, sites, now } = Route.useLoaderData();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || pending) return;
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const fields = new FormData(form, submitter);
    setPending(true);
    setMessage("");
    setError("");
    setLink("");
    try {
      const response = await fetch("/admin/accounts/manage", {
        method: "POST",
        body: fields,
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "The change could not be saved.");
        return;
      }
      if (result.token) {
        const url = new URL("/admin/accounts/invite", window.location.origin);
        url.hash = new URLSearchParams({ token: result.token }).toString();
        setLink(url.href);
      }
      setMessage(result.message ?? "Invitation ready to copy.");
      await router.invalidate();
    } catch {
      setError(
        "The change could not be confirmed. Refresh the page and check the current status.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-6 px-4 py-8">
      <a
        href="/admin"
        className="text-sm font-semibold underline underline-offset-4"
      >
        Back to admin
      </a>
      <h1 className="text-4xl font-semibold tracking-tight">Manage admins</h1>
      {error && (
        <p role="alert" className="text-sm text-[var(--app-danger)]">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {link && (
        <div className="space-y-2 rounded-xl border bg-[var(--app-card)] p-4">
          <label htmlFor="setup-link" className="text-sm font-semibold">
            One-time setup link
          </label>
          <div className="flex gap-2">
            <Input
              id="setup-link"
              value={link}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  setMessage("Setup link copied.");
                } catch {
                  document.getElementById("setup-link")?.focus();
                  setMessage("Select and copy the setup link.");
                }
              }}
            >
              Copy link
            </Button>
          </div>
        </div>
      )}

      <section className="space-y-4 rounded-2xl border bg-[var(--app-card)] p-5">
        <h2 className="text-xl font-semibold">Invite a house admin</h2>
        <p className="text-sm text-[var(--app-muted)]">
          Share the setup link directly with the recipient. It expires after
          seven days.
        </p>
        <form onSubmit={submit} className="space-y-4" method="post">
          <label
            htmlFor="invite-email"
            className="block space-y-1 text-sm font-semibold"
          >
            Email
            <Input
              id="invite-email"
              name="email"
              type="email"
              autoComplete="off"
              required
            />
          </label>
          <HouseFields sites={sites} />
          <Button
            type="submit"
            name="action"
            value="invite"
            disabled={!ready || pending}
          >
            Create invite
          </Button>
        </form>
      </section>

      <section className="space-y-4 rounded-2xl border bg-[var(--app-card)] p-5">
        <h2 className="text-xl font-semibold">Pending invitations</h2>
        {!invites.length && (
          <p className="text-sm text-[var(--app-muted)]">
            No pending invitations.
          </p>
        )}
        {invites.map((invite) => (
          <form
            key={invite.id}
            onSubmit={submit}
            method="post"
            className="space-y-2 border-t pt-4"
          >
            <input type="hidden" name="id" value={invite.id} />
            <p className="break-all font-semibold">{invite.email}</p>
            <p className="text-sm text-[var(--app-muted)]">
              {invite.allHouses
                ? "All houses"
                : sites
                    .filter(({ id }) => invite.siteIds.includes(id))
                    .map(({ name }) => name)
                    .join(", ") || "No active houses"}
              {" · "}
              {invite.expiresAt.getTime() <= now
                ? "Expired"
                : `Expires ${invite.expiresAt.toISOString().slice(0, 10)} (UTC)`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="outline"
                name="action"
                value="regenerate"
                disabled={!ready || pending}
              >
                Regenerate link
              </Button>
              <Button
                type="submit"
                variant="ghost"
                name="action"
                value="cancel"
                disabled={!ready || pending}
              >
                Cancel invite
              </Button>
            </div>
          </form>
        ))}
      </section>

      <section className="space-y-4 rounded-2xl border bg-[var(--app-card)] p-5">
        <h2 className="text-xl font-semibold">House admins</h2>
        {!admins.length && (
          <p className="text-sm text-[var(--app-muted)]">
            No house admins yet.
          </p>
        )}
        {admins.map((admin) => (
          <form
            key={JSON.stringify(admin)}
            onSubmit={submit}
            method="post"
            className="space-y-3 border-t pt-4"
          >
            <input type="hidden" name="id" value={admin.id} />
            <p className="break-all font-semibold">{admin.email}</p>
            <HouseFields sites={sites} grants={admin} />
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                name="action"
                value="save"
                disabled={!ready || pending}
              >
                Save access
              </Button>
              <Button
                type="submit"
                variant="outline"
                name="action"
                value="revoke"
                disabled={!ready || pending}
                onClick={(event) => {
                  if (
                    !window.confirm(`Revoke admin access for ${admin.email}?`)
                  )
                    event.preventDefault();
                }}
              >
                Revoke admin
              </Button>
            </div>
          </form>
        ))}
      </section>
    </main>
  );
}
