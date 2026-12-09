import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { loadAppConfig } from "../app-config";
import { getDb } from "../db";
import { adminInvitations, adminSessions, adminUsers } from "../db-schema";
import { ensureAuthSchema, normalizeEmail } from "./index";
import { hashPassword } from "./password";

const inviteLifetimeMs = 7 * 24 * 60 * 60 * 1_000;
const accountId = z.coerce.number().int().positive();
const grantFields = {
  allHouses: z.boolean(),
  siteIds: z.array(z.string()),
};
const accountAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invite"), email: z.email(), ...grantFields }),
  z.object({ action: z.literal("save"), id: accountId, ...grantFields }),
  z.object({
    action: z.enum(["cancel", "regenerate", "revoke"]),
    id: accountId,
  }),
]);
const setupInput = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: z.string().min(10).max(1_024),
});

function hashInvite(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

function newInvitation() {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashInvite(token),
    expiresAt: new Date(Date.now() + inviteLifetimeMs),
  };
}

const accountColumns = {
  id: adminUsers.id,
  email: adminUsers.email,
  allHouses: adminUsers.allHouses,
  siteIds: adminUsers.siteIds,
};

export async function getManagedAdminAccounts() {
  await ensureAuthSchema();
  const db = getDb();
  const [admins, invites] = await Promise.all([
    db
      .select(accountColumns)
      .from(adminUsers)
      .where(
        and(eq(adminUsers.role, "house_admin"), isNull(adminUsers.revokedAt)),
      )
      .orderBy(adminUsers.email),
    db
      .select({
        id: adminInvitations.id,
        email: adminInvitations.email,
        allHouses: adminInvitations.allHouses,
        siteIds: adminInvitations.siteIds,
        expiresAt: adminInvitations.expiresAt,
      })
      .from(adminInvitations)
      .orderBy(adminInvitations.email),
  ]);
  return { admins, invites };
}

export async function manageAdminAccount(form: FormData) {
  const parsed = accountAction.safeParse({
    action: form.get("action"),
    email: normalizeEmail(String(form.get("email") ?? "")),
    id: form.get("id"),
    allHouses: form.has("allHouses"),
    siteIds: form.getAll("siteIds"),
  });
  if (!parsed.success)
    return { error: "Enter a valid email and house access." };

  await ensureAuthSchema();
  const db = getDb();
  const action = parsed.data;
  if (action.action === "invite" || action.action === "save") {
    const config = await loadAppConfig();
    const siteIds = [...new Set(action.siteIds)];
    if (
      !action.allHouses &&
      (siteIds.length === 0 ||
        siteIds.some((id) => !config.sites.some(({ site }) => site.id === id)))
    ) {
      return { error: "Select at least one configured house or All houses." };
    }
    const grants = {
      allHouses: action.allHouses,
      siteIds: action.allHouses ? [] : siteIds,
    };
    if (action.action === "save") {
      const [updated] = await db
        .update(adminUsers)
        .set({ ...grants, updatedAt: new Date() })
        .where(
          and(
            eq(adminUsers.id, action.id),
            eq(adminUsers.role, "house_admin"),
            isNull(adminUsers.revokedAt),
          ),
        )
        .returning({ id: adminUsers.id });
      return updated
        ? { message: "House access updated." }
        : { error: "That house admin is no longer active." };
    }

    const { token, tokenHash, expiresAt } = newInvitation();
    return db.transaction(async (tx) => {
      const [created] = await tx
        .insert(adminInvitations)
        .values({
          email: action.email,
          ...grants,
          tokenHash,
          expiresAt,
        })
        .onConflictDoNothing()
        .returning({ id: adminInvitations.id });
      if (!created)
        return {
          error:
            "An invitation already exists for that email. Regenerate it below.",
        };

      const [existing] = await tx
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(
          and(eq(adminUsers.email, action.email), isNull(adminUsers.revokedAt)),
        )
        .limit(1);
      if (existing) {
        await tx
          .delete(adminInvitations)
          .where(eq(adminInvitations.id, created.id));
        return { error: "That email already has an admin account." };
      }
      return { token };
    });
  }

  if (action.action === "regenerate") {
    const { token, tokenHash, expiresAt } = newInvitation();
    const [updated] = await db
      .update(adminInvitations)
      .set({ tokenHash, expiresAt })
      .where(eq(adminInvitations.id, action.id))
      .returning({ id: adminInvitations.id });
    return updated
      ? { token }
      : { error: "That invitation is no longer pending." };
  }

  if (action.action === "cancel") {
    const [removed] = await db
      .delete(adminInvitations)
      .where(eq(adminInvitations.id, action.id))
      .returning({ id: adminInvitations.id });
    return removed
      ? { message: "Invitation cancelled." }
      : { error: "That invitation is no longer pending." };
  }

  return db.transaction(async (tx) => {
    const [revoked] = await tx
      .update(adminUsers)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(adminUsers.id, action.id),
          eq(adminUsers.role, "house_admin"),
          isNull(adminUsers.revokedAt),
        ),
      )
      .returning({ id: adminUsers.id });
    if (!revoked) return { error: "That house admin is no longer active." };

    await tx.delete(adminSessions).where(eq(adminSessions.userId, revoked.id));
    return { message: "Admin access revoked." };
  });
}

export async function acceptAdminInvitation(input: {
  token: string;
  password: string;
}) {
  const parsed = setupInput.safeParse(input);
  if (!parsed.success) return false;

  await ensureAuthSchema();
  const db = getDb();
  const tokenHash = hashInvite(parsed.data.token);
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .delete(adminInvitations)
      .where(
        and(
          eq(adminInvitations.tokenHash, tokenHash),
          gt(adminInvitations.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .returning();
    if (!invite) return false;

    const grants = { allHouses: invite.allHouses, siteIds: invite.siteIds };
    const passwordHash = hashPassword(parsed.data.password);
    const [user] = await tx
      .insert(adminUsers)
      .values({
        email: invite.email,
        passwordHash,
        ...grants,
      })
      .onConflictDoUpdate({
        target: adminUsers.email,
        set: {
          ...grants,
          passwordHash,
          revokedAt: null,
          updatedAt: new Date(),
        },
        setWhere: and(
          eq(adminUsers.role, "house_admin"),
          isNotNull(adminUsers.revokedAt),
        ),
      })
      .returning({ id: adminUsers.id });
    return Boolean(user);
  });
}
