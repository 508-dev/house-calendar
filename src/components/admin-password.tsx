import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type PasswordErrorField =
  | "confirmNewPassword"
  | "currentPassword"
  | "newPassword";

function parsePasswordErrorField(
  value: unknown,
): PasswordErrorField | undefined {
  return value === "confirmNewPassword" ||
    value === "currentPassword" ||
    value === "newPassword"
    ? value
    : undefined;
}

export function parsePasswordSearch(search: Record<string, unknown>) {
  return {
    passwordError:
      typeof search.passwordError === "string"
        ? search.passwordError
        : undefined,
    passwordErrorField: parsePasswordErrorField(search.passwordErrorField),
    passwordMessage:
      typeof search.passwordMessage === "string"
        ? search.passwordMessage
        : undefined,
  };
}

export function Notice({
  kind,
  message,
}: {
  kind: "error" | "info";
  message?: string;
}) {
  if (!message) {
    return null;
  }

  const classes =
    kind === "error"
      ? "border-[color:var(--app-danger)]/25 bg-[color:var(--app-danger)]/8 text-[color:var(--app-danger)]"
      : "border-[color:var(--app-accent)]/20 bg-[color:var(--app-accent)]/8 text-[var(--app-accent-strong)]";

  return (
    <p className={`rounded-2xl border px-4 py-3 text-sm ${classes}`}>
      {message}
    </p>
  );
}

export function AdminPasswordForm({
  action,
  passwordError,
  passwordErrorField,
  passwordMessage,
}: ReturnType<typeof parsePasswordSearch> & { action: string }) {
  const [clientPasswordError, setClientPasswordError] = useState<
    string | undefined
  >();
  const currentPasswordError =
    passwordErrorField === "currentPassword" ? passwordError : undefined;
  const newPasswordError =
    passwordErrorField === "newPassword" ? passwordError : undefined;
  const confirmNewPasswordError =
    clientPasswordError ??
    (passwordErrorField === "confirmNewPassword" ? passwordError : undefined);
  const passwordFormError =
    passwordError && !passwordErrorField ? passwordError : undefined;

  function handlePasswordChangeSubmit(event: FormEvent<HTMLFormElement>): void {
    const form = event.currentTarget;
    const newPassword = form.elements.namedItem("newPassword");
    const confirmNewPassword = form.elements.namedItem("confirmNewPassword");

    if (
      !(newPassword instanceof HTMLInputElement) ||
      !(confirmNewPassword instanceof HTMLInputElement)
    ) {
      return;
    }

    confirmNewPassword.setCustomValidity("");
    setClientPasswordError(undefined);

    if (newPassword.value === confirmNewPassword.value) {
      return;
    }

    event.preventDefault();
    confirmNewPassword.setCustomValidity("New passwords do not match.");
    setClientPasswordError("New passwords do not match.");
    confirmNewPassword.reportValidity();
  }

  return (
    <section className="rounded-[2rem] border border-[color:var(--app-card-border)] bg-[color:var(--app-card)] p-6 shadow-[var(--app-shadow)]">
      <p className="font-[family-name:var(--font-mono)] text-xs uppercase tracking-[0.28em] text-[var(--app-muted)]">
        Account security
      </p>
      <h2 className="mt-3 text-xl font-semibold">Change password</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--app-muted)]">
        Changing your password signs out your other sessions.
      </p>
      <div className="mt-4">
        <Notice kind="error" message={passwordFormError} />
        <Notice kind="info" message={passwordMessage} />
      </div>

      <form
        action={action}
        method="post"
        className="mt-5 space-y-4"
        onSubmit={handlePasswordChangeSubmit}
      >
        <div>
          <Label htmlFor="currentPassword" className="mb-2">
            Current password
          </Label>
          <Input
            aria-describedby={
              currentPasswordError ? "currentPasswordError" : undefined
            }
            aria-invalid={currentPasswordError ? true : undefined}
            autoComplete="current-password"
            className="h-auto rounded-2xl border-[color:var(--app-card-border)] bg-white/90 px-4 py-3 text-base focus-visible:border-[color:var(--app-accent)]"
            id="currentPassword"
            name="currentPassword"
            required
            type="password"
          />
          {currentPasswordError ? (
            <p
              id="currentPasswordError"
              className="mt-2 text-sm font-medium text-[color:var(--app-danger)]"
            >
              {currentPasswordError}
            </p>
          ) : null}
        </div>

        <div>
          <Label htmlFor="newPassword" className="mb-2">
            New password
          </Label>
          <Input
            aria-describedby={newPasswordError ? "newPasswordError" : undefined}
            aria-invalid={newPasswordError ? true : undefined}
            onInput={(event) => {
              const confirmNewPassword =
                event.currentTarget.form?.elements.namedItem(
                  "confirmNewPassword",
                );

              if (confirmNewPassword instanceof HTMLInputElement) {
                confirmNewPassword.setCustomValidity("");
              }

              setClientPasswordError(undefined);
            }}
            autoComplete="new-password"
            className="h-auto rounded-2xl border-[color:var(--app-card-border)] bg-white/90 px-4 py-3 text-base focus-visible:border-[color:var(--app-accent)]"
            id="newPassword"
            minLength={10}
            name="newPassword"
            required
            type="password"
          />
          {newPasswordError ? (
            <p
              id="newPasswordError"
              className="mt-2 text-sm font-medium text-[color:var(--app-danger)]"
            >
              {newPasswordError}
            </p>
          ) : null}
        </div>

        <div>
          <Label htmlFor="confirmNewPassword" className="mb-2">
            Confirm new password
          </Label>
          <Input
            aria-describedby={
              confirmNewPasswordError ? "confirmNewPasswordError" : undefined
            }
            aria-invalid={confirmNewPasswordError ? true : undefined}
            autoComplete="new-password"
            className="h-auto rounded-2xl border-[color:var(--app-card-border)] bg-white/90 px-4 py-3 text-base focus-visible:border-[color:var(--app-accent)]"
            id="confirmNewPassword"
            minLength={10}
            name="confirmNewPassword"
            onInput={(event) => {
              event.currentTarget.setCustomValidity("");
              setClientPasswordError(undefined);
            }}
            required
            type="password"
          />
          {confirmNewPasswordError ? (
            <p
              id="confirmNewPasswordError"
              className="mt-2 text-sm font-medium text-[color:var(--app-danger)]"
            >
              {confirmNewPasswordError}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          variant="outline"
          className="h-auto rounded-full border-[color:var(--app-card-border)] bg-white/75 px-4 py-2 text-sm font-semibold"
        >
          Change password
        </Button>
      </form>
    </section>
  );
}
