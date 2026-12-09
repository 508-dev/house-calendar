import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import type { AdminSecurityConfig } from "@/lib/config/config";
import { getDb, getSql } from "../db";
import {
  type AdminRole,
  adminBootstrapCodes,
  adminSessions,
  adminUsers,
} from "../db-schema";
import { serverEnv } from "../env";
import { appendSetCookie, readCookie, serializeCookie } from "../http-cookies";
import {
  generateBootstrapCode,
  getBootstrapCodeExpiry,
  hashBootstrapCode,
} from "./bootstrap-code";
import {
  checkAdminLoginProtection,
  checkAdminPasswordChangeProtection,
  clearAdminLoginFailures,
  delayAfterFailedAdminLogin,
  isAdminLoginProtectionFullyDisabled,
  recordAdminLoginFailure,
} from "./login-protection";
import { hashPassword, verifyPassword } from "./password";

const ADMIN_SESSION_COOKIE = "house_calendar_admin_session";
const ADMIN_SESSION_DURATION_DAYS = 30;
const ADMIN_PASSWORD_MIN_LENGTH = 10;
const DEV_BOOTSTRAP_DISABLED_MESSAGE =
  "Development admin bootstrap is disabled in production.";

const setupInputSchema = z.object({
  bootstrapCode: z.string().min(1),
  email: z.string().trim().email(),
  password: z.string().min(ADMIN_PASSWORD_MIN_LENGTH),
});

const loginInputSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const directSetupInputSchema = loginInputSchema.extend({
  password: z.string().min(ADMIN_PASSWORD_MIN_LENGTH),
});

const passwordChangeInputSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password."),
  newPassword: z
    .string()
    .min(
      ADMIN_PASSWORD_MIN_LENGTH,
      "New password must be at least 10 characters.",
    ),
});

export type AdminSession = {
  email: string;
  expiresAt: Date;
  token: string;
  userId: number;
};

export type AdminAccess = {
  role: AdminRole;
  allHouses: boolean;
  siteIds: string[];
};

export type CurrentAdminSession = Omit<AdminSession, "token"> & AdminAccess;

type AdminAuthState = {
  adminEmail: string | null;
  bootstrapCodeReady: boolean;
  databaseConfigured: boolean;
  initialized: boolean;
  session: CurrentAdminSession | null;
};

type AuthActionResult<Session extends AdminSession = AdminSession> =
  | {
      challengeRequired?: boolean;
      error: string;
      ok: false;
    }
  | {
      ok: true;
      session: Session;
    };

type DirectBootstrapResult =
  | {
      error: string;
      ok: false;
    }
  | {
      created: boolean;
      email: string;
      ok: true;
    };

type AdminPasswordResetResult =
  | {
      error: string;
      ok: false;
    }
  | {
      email: string;
      ok: true;
      revokedSessionCount: number;
    };

type AdminPasswordChangeResult =
  | {
      error: string;
      ok: false;
      passwordErrorField?: "currentPassword" | "newPassword";
      requiresLogin?: boolean;
    }
  | {
      ok: true;
      session: AdminSession;
    };

type AuthDb = ReturnType<typeof getDb>;
type AuthDbWriter = Pick<AuthDb, "insert">;

let schemaReadyPromise: Promise<void> | undefined;
let dummyPasswordHash: string | undefined;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

function getDummyPasswordHash(): string {
  dummyPasswordHash ??= hashPassword(
    "house-calendar dummy password for login timing",
  );

  return dummyPasswordHash;
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  if ("code" in error && typeof error.code === "string") {
    return error.code;
  }

  if ("cause" in error) {
    return getErrorCode(error.cause);
  }

  return undefined;
}

function getErrorMessages(error: unknown): string[] {
  if (typeof error !== "object" || error === null) {
    return [];
  }

  const messages: string[] = [];

  if ("message" in error && typeof error.message === "string") {
    messages.push(error.message);
  }

  if ("cause" in error) {
    messages.push(...getErrorMessages(error.cause));
  }

  return messages;
}

function isAdminAlreadyCompleteError(error: unknown): boolean {
  if (getErrorCode(error) === "23505") {
    return true;
  }

  return getErrorMessages(error).some(
    (message) =>
      message.includes("admin_users_singleton_idx") ||
      message.includes("duplicate key value violates unique constraint"),
  );
}

function userFacingAuthError(
  message: string,
  options?: {
    passwordErrorField?: "currentPassword" | "newPassword";
    requiresLogin?: boolean;
  },
): Error & {
  passwordErrorField?: "currentPassword" | "newPassword";
  requiresLogin?: boolean;
  userFacing: true;
} {
  return Object.assign(new Error(message), {
    passwordErrorField: options?.passwordErrorField,
    requiresLogin: options?.requiresLogin,
    userFacing: true as const,
  });
}

function isUserFacingAuthError(error: unknown): error is Error & {
  passwordErrorField?: "currentPassword" | "newPassword";
  requiresLogin?: boolean;
  userFacing: true;
} {
  return (
    error instanceof Error && "userFacing" in error && error.userFacing === true
  );
}

export async function ensureAuthSchema(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const sql = getSql();

      await sql`
        create table if not exists admin_users (
          id integer primary key generated always as identity,
          email text not null unique,
          password_hash text not null,
          role text not null default 'house_admin'
            constraint admin_users_role_check check (role in ('owner', 'house_admin')),
          all_houses boolean not null default false,
          site_ids text[] not null default '{}',
          revoked_at timestamptz,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        )
      `;

      await sql`
        create unique index if not exists admin_users_owner_idx
        on admin_users (role) where role = 'owner'
      `;

      await sql`
        create table if not exists admin_invitations (
          id integer primary key generated always as identity,
          email text not null unique,
          token_hash text not null unique,
          all_houses boolean not null default false,
          site_ids text[] not null default '{}',
          expires_at timestamptz not null
        )
      `;

      await sql`
        create table if not exists delegated_calendar_writes (
          user_id integer not null references admin_users(id),
          site_id text not null,
          event_id text not null,
          calendar_id text not null,
          payload_hash text not null,
          confirmed_at timestamptz,
          created_at timestamptz not null default now(),
          constraint delegated_calendar_writes_pk
            primary key (site_id, calendar_id, event_id, user_id, payload_hash)
        )
      `;

      await sql`
        create table if not exists admin_sessions (
          id integer primary key generated always as identity,
          user_id integer not null references admin_users(id) on delete cascade,
          token_hash text not null unique,
          expires_at timestamptz not null,
          created_at timestamptz not null default now(),
          last_seen_at timestamptz not null default now()
        )
      `;

      await sql`
        create index if not exists admin_sessions_user_id_idx
        on admin_sessions (user_id)
      `;

      await sql`
        create table if not exists admin_bootstrap_codes (
          id integer primary key generated always as identity,
          code_hash text not null unique,
          expires_at timestamptz not null,
          used_at timestamptz,
          created_at timestamptz not null default now()
        )
      `;

      await sql`
        create index if not exists admin_bootstrap_codes_lookup_idx
        on admin_bootstrap_codes (used_at, expires_at)
      `;
    })().catch((error) => {
      schemaReadyPromise = undefined;
      throw error;
    });
  }

  await schemaReadyPromise;
}

async function getAdminCount(): Promise<number> {
  await ensureAuthSchema();
  const db = getDb();
  const [row] = await db
    .select({ value: count() })
    .from(adminUsers)
    .where(eq(adminUsers.role, "owner"));

  return row?.value ?? 0;
}

async function getAdminEmail(): Promise<string | null> {
  await ensureAuthSchema();
  const db = getDb();
  const [row] = await db
    .select({ email: adminUsers.email })
    .from(adminUsers)
    .where(eq(adminUsers.role, "owner"))
    .limit(1);

  return row?.email ?? null;
}

async function hasPendingBootstrapCode(): Promise<boolean> {
  await ensureAuthSchema();
  const db = getDb();
  const [row] = await db
    .select({ id: adminBootstrapCodes.id })
    .from(adminBootstrapCodes)
    .where(
      and(
        isNull(adminBootstrapCodes.usedAt),
        gt(adminBootstrapCodes.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return Boolean(row);
}

async function createAdminSession(
  userId: number,
  email: string,
  db: AuthDbWriter = getDb(),
): Promise<AdminSession> {
  await ensureAuthSchema();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(
    Date.now() + ADMIN_SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000,
  );

  await db.insert(adminSessions).values({
    expiresAt,
    tokenHash: hashSessionToken(token),
    userId,
  });

  return {
    email,
    expiresAt,
    token,
    userId,
  };
}

export function setAdminSessionCookie(
  response: Response,
  session: AdminSession,
): void {
  appendSetCookie(
    response,
    serializeCookie({
      expires: session.expiresAt,
      httpOnly: true,
      name: ADMIN_SESSION_COOKIE,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      value: session.token,
    }),
  );
}

export function clearAdminSessionCookie(response: Response): void {
  appendSetCookie(
    response,
    serializeCookie({
      expires: new Date(0),
      httpOnly: true,
      name: ADMIN_SESSION_COOKIE,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      value: "",
    }),
  );
}

export function getAdminSessionToken(
  cookieHeader: string | null | undefined,
): string | undefined {
  return readCookie(cookieHeader, ADMIN_SESSION_COOKIE);
}

export async function revokeAdminSession(
  token: string | undefined,
): Promise<void> {
  if (!token || !serverEnv.DATABASE_URL) {
    return;
  }

  await ensureAuthSchema();
  const db = getDb();

  await db
    .delete(adminSessions)
    .where(eq(adminSessions.tokenHash, hashSessionToken(token)));
}

export async function getCurrentAdminSession(
  cookieHeader: string | null | undefined,
): Promise<CurrentAdminSession | null> {
  if (!serverEnv.DATABASE_URL) {
    return null;
  }

  await ensureAuthSchema();
  const token = getAdminSessionToken(cookieHeader);

  if (!token) {
    return null;
  }

  const db = getDb();

  await db
    .delete(adminSessions)
    .where(lte(adminSessions.expiresAt, new Date()));

  const [row] = await db
    .select({
      email: adminUsers.email,
      expiresAt: adminSessions.expiresAt,
      userId: adminSessions.userId,
      role: adminUsers.role,
      allHouses: adminUsers.allHouses,
      siteIds: adminUsers.siteIds,
    })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
    .where(
      and(
        eq(adminSessions.tokenHash, hashSessionToken(token)),
        gt(adminSessions.expiresAt, new Date()),
        isNull(adminUsers.revokedAt),
      ),
    )
    .limit(1);

  if (!row) {
    return null;
  }

  await db
    .update(adminSessions)
    .set({ lastSeenAt: new Date() })
    .where(eq(adminSessions.tokenHash, hashSessionToken(token)));

  return row;
}

export async function getAdminAuthState(): Promise<AdminAuthState> {
  return getAdminAuthStateForCookieHeader(undefined);
}

export async function getAdminAuthStateForCookieHeader(
  cookieHeader: string | null | undefined,
): Promise<AdminAuthState> {
  const databaseConfigured = Boolean(serverEnv.DATABASE_URL);

  if (!databaseConfigured) {
    return {
      adminEmail: null,
      bootstrapCodeReady: false,
      databaseConfigured,
      initialized: false,
      session: null,
    };
  }

  const initialized = (await getAdminCount()) > 0;
  const session = initialized
    ? await getCurrentAdminSession(cookieHeader)
    : null;

  return {
    adminEmail: initialized ? await getAdminEmail() : null,
    bootstrapCodeReady: initialized ? false : await hasPendingBootstrapCode(),
    databaseConfigured,
    initialized,
    session,
  };
}

export async function bootstrapAdmin(input: {
  bootstrapCode: string;
  email: string;
  password: string;
}): Promise<AuthActionResult> {
  if (!serverEnv.DATABASE_URL) {
    return { error: "DATABASE_URL is not configured.", ok: false };
  }

  const parsed = setupInputSchema.safeParse(input);

  if (!parsed.success) {
    return {
      error:
        parsed.error.flatten().formErrors[0] ??
        parsed.error.flatten().fieldErrors.password?.[0] ??
        "Enter a valid admin email and a password of at least 10 characters.",
      ok: false,
    };
  }

  await ensureAuthSchema();
  const db = getDb();
  const email = normalizeEmail(parsed.data.email);
  const passwordHash = hashPassword(parsed.data.password);
  const codeHash = hashBootstrapCode(parsed.data.bootstrapCode);

  try {
    const setupResult = await db.transaction(async (transactionDb) => {
      const [consumedCode] = await transactionDb
        .update(adminBootstrapCodes)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(adminBootstrapCodes.codeHash, codeHash),
            isNull(adminBootstrapCodes.usedAt),
            gt(adminBootstrapCodes.expiresAt, new Date()),
          ),
        )
        .returning({ id: adminBootstrapCodes.id });

      if (!consumedCode) {
        throw new Error("Bootstrap code is invalid, expired, or already used.");
      }

      const [user] = await transactionDb
        .insert(adminUsers)
        .values({
          email,
          passwordHash,
          role: "owner",
        })
        .returning({ email: adminUsers.email, id: adminUsers.id });

      const session = await createAdminSession(
        user.id,
        user.email,
        transactionDb,
      );

      return { session };
    });

    return {
      ok: true,
      session: setupResult.session,
    };
  } catch (error) {
    if (isAdminAlreadyCompleteError(error)) {
      return { error: "Admin setup is already complete.", ok: false };
    }

    if (error instanceof Error) {
      return { error: error.message, ok: false };
    }

    return { error: "Admin setup failed.", ok: false };
  }
}

export async function loginAdmin(input: {
  adminSecurity: AdminSecurityConfig;
  challengeToken?: string;
  email: string;
  password: string;
  request?: Request;
}): Promise<AuthActionResult<AdminSession & AdminAccess>> {
  if (!serverEnv.DATABASE_URL) {
    return { error: "DATABASE_URL is not configured.", ok: false };
  }

  const parsed = loginInputSchema.safeParse(input);
  const protectionFullyDisabled = isAdminLoginProtectionFullyDisabled(
    input.adminSecurity,
  );

  if (!parsed.success) {
    if (!protectionFullyDisabled) {
      await recordAdminLoginFailure({
        adminSecurity: input.adminSecurity,
        email: input.email,
        reason: "invalid_input",
        request: input.request,
      });
      await delayAfterFailedAdminLogin(input.adminSecurity);
    }

    return { error: "Enter a valid admin email and password.", ok: false };
  }

  await ensureAuthSchema();
  const db = getDb();
  const email = normalizeEmail(parsed.data.email);
  const protection = await checkAdminLoginProtection({
    adminSecurity: input.adminSecurity,
    challengeToken: input.challengeToken,
    email,
    request: input.request,
  });

  if (!protection.ok) {
    if (protection.recordFailure) {
      await recordAdminLoginFailure({
        adminSecurity: input.adminSecurity,
        email,
        keys: protection.keys,
        reason: protection.challengeRequired ? "challenge_failed" : "locked",
      });
    }

    await delayAfterFailedAdminLogin(input.adminSecurity);
    return {
      challengeRequired: protection.challengeRequired,
      error: protection.error,
      ok: false,
    };
  }

  const [user] = await db
    .select({
      email: adminUsers.email,
      id: adminUsers.id,
      passwordHash: adminUsers.passwordHash,
    })
    .from(adminUsers)
    .where(and(eq(adminUsers.email, email), isNull(adminUsers.revokedAt)))
    .limit(1);

  const passwordMatches = verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? getDummyPasswordHash(),
  );

  if (!user || !passwordMatches) {
    if (!protectionFullyDisabled) {
      await recordAdminLoginFailure({
        adminSecurity: input.adminSecurity,
        email,
        keys: protection.keys,
        reason: "invalid_credentials",
      });
      await delayAfterFailedAdminLogin(input.adminSecurity);
    }

    return {
      challengeRequired: protection.challengeRequiredAfterFailure,
      error: "Email or password is incorrect.",
      ok: false,
    };
  }

  if (!protectionFullyDisabled) {
    await clearAdminLoginFailures({
      email,
      keys: protection.keys,
    });
  }

  const session = await db.transaction(async (tx) => {
    const [active] = await tx
      .select({
        role: adminUsers.role,
        allHouses: adminUsers.allHouses,
        siteIds: adminUsers.siteIds,
      })
      .from(adminUsers)
      .where(
        and(
          eq(adminUsers.id, user.id),
          eq(adminUsers.passwordHash, user.passwordHash),
          isNull(adminUsers.revokedAt),
        ),
      )
      .for("update");
    return active
      ? { ...(await createAdminSession(user.id, user.email, tx)), ...active }
      : null;
  });
  return session
    ? { ok: true, session }
    : { error: "Email or password is incorrect.", ok: false };
}

export async function createBootstrapCode(): Promise<{
  code: string;
  expiresAt: Date;
}> {
  if (!serverEnv.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured.");
  }

  await ensureAuthSchema();

  if ((await getAdminCount()) > 0) {
    throw new Error("Admin setup is already complete.");
  }

  const db = getDb();
  const code = generateBootstrapCode();
  const expiresAt = getBootstrapCodeExpiry();

  await db.insert(adminBootstrapCodes).values({
    codeHash: hashBootstrapCode(code),
    expiresAt,
  });

  return {
    code,
    expiresAt,
  };
}

export async function bootstrapAdminForDevelopment(input: {
  email: string;
  password: string;
}): Promise<DirectBootstrapResult> {
  if (process.env.NODE_ENV === "production") {
    return {
      error: DEV_BOOTSTRAP_DISABLED_MESSAGE,
      ok: false,
    };
  }

  if (!serverEnv.DATABASE_URL) {
    return { error: "DATABASE_URL is not configured.", ok: false };
  }

  const parsed = directSetupInputSchema.safeParse(input);

  if (!parsed.success) {
    return {
      error:
        parsed.error.flatten().formErrors[0] ??
        parsed.error.flatten().fieldErrors.password?.[0] ??
        "Enter a valid admin email and a password of at least 10 characters.",
      ok: false,
    };
  }

  await ensureAuthSchema();
  const db = getDb();
  const email = normalizeEmail(parsed.data.email);
  const passwordHash = hashPassword(parsed.data.password);

  try {
    const [user] = await db
      .insert(adminUsers)
      .values({
        email,
        passwordHash,
        role: "owner",
      })
      .returning({ email: adminUsers.email });

    return {
      created: true,
      email: user.email,
      ok: true,
    };
  } catch (error) {
    if (isAdminAlreadyCompleteError(error)) {
      return {
        created: false,
        email: (await getAdminEmail()) ?? email,
        ok: true,
      };
    }

    if (error instanceof Error) {
      return { error: error.message, ok: false };
    }

    return { error: "Development admin bootstrap failed.", ok: false };
  }
}

export async function resetAdminPassword(input: {
  email: string;
  password: string;
}): Promise<AdminPasswordResetResult> {
  if (!serverEnv.DATABASE_URL) {
    return { error: "DATABASE_URL is not configured.", ok: false };
  }

  const parsed = directSetupInputSchema.safeParse(input);

  if (!parsed.success) {
    return {
      error:
        parsed.error.flatten().formErrors[0] ??
        parsed.error.flatten().fieldErrors.password?.[0] ??
        "Enter a valid admin email and a password of at least 10 characters.",
      ok: false,
    };
  }

  await ensureAuthSchema();
  const db = getDb();
  const email = normalizeEmail(parsed.data.email);
  const passwordHash = hashPassword(parsed.data.password);

  try {
    const resetResult = await db.transaction(async (transactionDb) => {
      const [user] = await transactionDb
        .select({
          email: adminUsers.email,
          id: adminUsers.id,
        })
        .from(adminUsers)
        .where(and(eq(adminUsers.email, email), isNull(adminUsers.revokedAt)))
        .limit(1)
        .for("update");

      if (!user) {
        throw new Error("No active admin account matches that email.");
      }

      await transactionDb
        .update(adminUsers)
        .set({
          passwordHash,
          updatedAt: new Date(),
        })
        .where(and(eq(adminUsers.id, user.id), isNull(adminUsers.revokedAt)));

      const revokedSessions = await transactionDb
        .delete(adminSessions)
        .where(eq(adminSessions.userId, user.id))
        .returning({ id: adminSessions.id });

      return {
        email: user.email,
        revokedSessionCount: revokedSessions.length,
      };
    });

    return {
      email: resetResult.email,
      ok: true,
      revokedSessionCount: resetResult.revokedSessionCount,
    };
  } catch (error) {
    if (error instanceof Error) {
      return { error: error.message, ok: false };
    }

    return { error: "Admin password reset failed.", ok: false };
  }
}

export async function changeAdminPassword(input: {
  adminSecurity: AdminSecurityConfig;
  currentPassword: string;
  currentSessionToken: string | undefined;
  newPassword: string;
  request?: Request;
}): Promise<AdminPasswordChangeResult> {
  if (!serverEnv.DATABASE_URL) {
    return { error: "DATABASE_URL is not configured.", ok: false };
  }

  if (!input.currentSessionToken) {
    return {
      error: "Admin session has expired. Sign in again.",
      ok: false,
      requiresLogin: true,
    };
  }

  const parsed = passwordChangeInputSchema.safeParse(input);

  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    const passwordErrorField = fieldErrors.currentPassword?.[0]
      ? "currentPassword"
      : fieldErrors.newPassword?.[0]
        ? "newPassword"
        : undefined;

    return {
      error:
        fieldErrors.currentPassword?.[0] ??
        fieldErrors.newPassword?.[0] ??
        "Enter your current password and a new password of at least 10 characters.",
      ok: false,
      passwordErrorField,
    };
  }

  await ensureAuthSchema();
  const db = getDb();
  const currentSessionTokenHash = hashSessionToken(input.currentSessionToken);
  const passwordChangeThrottleEnabled =
    input.adminSecurity.loginThrottle.enabled;

  try {
    const [user] = await db
      .select({
        email: adminUsers.email,
        id: adminUsers.id,
        passwordHash: adminUsers.passwordHash,
      })
      .from(adminSessions)
      .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
      .where(
        and(
          eq(adminSessions.tokenHash, currentSessionTokenHash),
          gt(adminSessions.expiresAt, new Date()),
          isNull(adminUsers.revokedAt),
        ),
      )
      .limit(1);

    if (!user) {
      throw userFacingAuthError("Admin session has expired. Sign in again.", {
        requiresLogin: true,
      });
    }

    const protection = await checkAdminPasswordChangeProtection({
      adminSecurity: input.adminSecurity,
      email: user.email,
      request: input.request,
    });

    if (!protection.ok) {
      throw userFacingAuthError(protection.error);
    }

    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      if (passwordChangeThrottleEnabled) {
        await recordAdminLoginFailure({
          adminSecurity: input.adminSecurity,
          email: user.email,
          keys: protection.keys,
          reason: "invalid_current_password",
        });
        await delayAfterFailedAdminLogin(input.adminSecurity);
      }

      throw userFacingAuthError("Current password is incorrect.", {
        passwordErrorField: "currentPassword",
      });
    }

    if (verifyPassword(parsed.data.newPassword, user.passwordHash)) {
      throw userFacingAuthError(
        "New password must be different from the current password.",
        {
          passwordErrorField: "newPassword",
        },
      );
    }

    if (passwordChangeThrottleEnabled) {
      await clearAdminLoginFailures({
        email: user.email,
        keys: protection.keys,
      });
    }

    const changeResult = await db.transaction(async (transactionDb) => {
      const newPasswordHash = hashPassword(parsed.data.newPassword);

      const updatedUsers = await transactionDb
        .update(adminUsers)
        .set({
          passwordHash: newPasswordHash,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(adminUsers.id, user.id),
            eq(adminUsers.passwordHash, user.passwordHash),
            isNull(adminUsers.revokedAt),
          ),
        )
        .returning({ id: adminUsers.id });

      if (updatedUsers.length === 0) {
        throw userFacingAuthError("Admin password changed. Sign in again.", {
          requiresLogin: true,
        });
      }

      await transactionDb
        .delete(adminSessions)
        .where(eq(adminSessions.userId, user.id));

      const session = await createAdminSession(
        user.id,
        user.email,
        transactionDb,
      );

      return { session };
    });

    return {
      ok: true,
      session: changeResult.session,
    };
  } catch (error) {
    if (isUserFacingAuthError(error)) {
      return {
        error: error.message,
        ok: false,
        passwordErrorField: error.passwordErrorField,
        requiresLogin: error.requiresLogin === true,
      };
    }

    return { error: "Admin password change failed.", ok: false };
  }
}
