import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  AdminPasswordForm,
  parsePasswordSearch,
} from "@/components/admin-password";
import { Button } from "@/components/ui/button";
import { getAdminProfile } from "@/lib/server/start/admin-accounts";

export const Route = createFileRoute("/admin/accounts/profile")({
  component: AdminProfile,
  head: () => ({ meta: [{ title: "Admin account" }] }),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  validateSearch: parsePasswordSearch,
  loader: async () => {
    const profile = await getAdminProfile();
    if (!profile) throw redirect({ href: "/admin/login" });
    return profile;
  },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleAdminPasswordChange } = await import(
          "@/lib/server/auth/password-change"
        );
        return handleAdminPasswordChange(request);
      },
    },
  },
});

function AdminProfile() {
  const profile = Route.useLoaderData();
  const feedback = Route.useSearch();
  return (
    <main className="mx-auto min-h-screen max-w-md space-y-4 px-4 py-8">
      {profile.hasHouses && (
        <a
          href="/admin"
          className="text-sm font-semibold underline underline-offset-4"
        >
          Back to admin
        </a>
      )}
      <h1 className="text-2xl font-semibold">Admin account</h1>
      <p>{profile.email}</p>
      {!profile.hasHouses && (
        <p role="status">
          You have no active house access. Ask the owner to update your access.
        </p>
      )}
      <AdminPasswordForm action="/admin/accounts/profile" {...feedback} />
      <form action="/admin/logout" method="post">
        <Button type="submit" variant="outline">
          Sign out
        </Button>
      </form>
    </main>
  );
}
