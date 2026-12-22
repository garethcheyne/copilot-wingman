-- Wingman migration 0007 — Better Auth sign-in, and API key allow-lists.
--
-- The UI now signs in with Better Auth (email + password, then a mandatory
-- authenticator-app code), the same as Wingman's sibling projects. Its tables
-- are the ones Better Auth generates for proxy/src/services/auth.ts.
--
-- Existing accounts are carried over with the same id and the same bcrypt
-- password (auth.ts keeps verifying bcrypt), so nobody needs a new password.
-- Nobody has a second factor yet: the first sign-in after this upgrade goes
-- straight to setting one up, and nothing else works until it is done.
--
-- The legacy `users` table is left as it is (now unused), so going back to an
-- older image still finds its account instead of reopening first-run setup.
-- Its sessions are removed. A later migration drops both tables.

CREATE TABLE IF NOT EXISTS "user" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "emailVerified" boolean NOT NULL,
    "image" text,
    "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "twoFactorEnabled" boolean,
    "role" text NOT NULL DEFAULT 'admin'
);

CREATE TABLE IF NOT EXISTS "session" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    "expiresAt" timestamptz NOT NULL,
    "token" text NOT NULL UNIQUE,
    "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamptz NOT NULL,
    "ipAddress" text,
    "userAgent" text,
    "userId" uuid NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    "accountId" text NOT NULL,
    "providerId" text NOT NULL,
    "userId" uuid NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" timestamptz,
    "refreshTokenExpiresAt" timestamptz,
    "scope" text,
    "password" text,
    "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expiresAt" timestamptz NOT NULL,
    "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "twoFactor" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    "secret" text NOT NULL,
    "backupCodes" text NOT NULL,
    "userId" uuid NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
    "verified" boolean,
    "failedVerificationCount" integer,
    "lockedUntil" timestamptz
);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");
CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
CREATE INDEX IF NOT EXISTS "twoFactor_secret_idx" ON "twoFactor" ("secret");
CREATE INDEX IF NOT EXISTS "twoFactor_userId_idx" ON "twoFactor" ("userId");

-- Carry the existing accounts over: same id, email = the old username, same password hash.
INSERT INTO "user" ("id", "name", "email", "emailVerified", "twoFactorEnabled", "role", "createdAt", "updatedAt")
SELECT u.id, COALESCE(NULLIF(u.display_name, ''), u.username), lower(u.username), true, false, u.role, u.created_at, u.updated_at
FROM users u
ON CONFLICT DO NOTHING;

INSERT INTO "account" ("accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
SELECT u.id::text, 'credential', u.id, u.password_hash, u.created_at, NOW()
FROM users u
WHERE EXISTS (SELECT 1 FROM "user" n WHERE n.id = u.id)
  AND NOT EXISTS (SELECT 1 FROM "account" a WHERE a."userId" = u.id AND a."providerId" = 'credential');

-- Old sessions can't be used any more; everyone signs in again (and sets up a second factor).
DELETE FROM user_sessions;

-- API keys record who created them against the new user table.
UPDATE api_keys SET created_by = NULL
WHERE created_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "user" n WHERE n.id = api_keys.created_by);

DO $$
DECLARE c text;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'api_keys'::regclass AND contype = 'f' AND confrelid = 'users'::regclass
    LOOP
        EXECUTE format('ALTER TABLE api_keys DROP CONSTRAINT %I', c);
    END LOOP;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'api_keys'::regclass AND contype = 'f' AND confrelid = '"user"'::regclass
    ) THEN
        ALTER TABLE api_keys ADD CONSTRAINT api_keys_created_by_user_fkey
            FOREIGN KEY (created_by) REFERENCES "user" ("id") ON DELETE SET NULL;
    END IF;
END $$;

-- Per-key allow-lists. Empty means no restriction.
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS allowed_ips TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS allowed_origins TEXT[] NOT NULL DEFAULT '{}';
