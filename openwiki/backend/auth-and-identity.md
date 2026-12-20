---
type: subsystem
title: Authentication, identity and teams
description: How the Mexerica backend signs people in, which bearer tokens it accepts (sessions, CLI/bot tokens, agent-run JWTs), MFA and step-up checks, device login for terminals, and team membership and role gates.
tags: [backend, auth, identity, teams, mfa, tokens]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-16T14:23:19.709Z
sources:
  - id: openwiki-source-0809e709fa20b129c2e7498f
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/data/TwoFactorApiTest.kt
  - id: openwiki-source-5c50c21499d0860103899d70
    resource: repo://apps/backend/src/config/core.ts
  - id: openwiki-source-0772b6ce5dcd7acccd38ce09
    resource: repo://apps/backend/src/lib/download-handoff-rate-limit.ts
  - id: openwiki-source-4a7999b868c56fa0e3712d04
    resource: repo://apps/backend/src/lib/identity/auth.ts
  - id: openwiki-source-dcf576d974c3599d70a9cd1a
    resource: repo://apps/backend/src/lib/identity/cli-tokens.ts
  - id: openwiki-source-ce4f4fa16f5467c38b459766
    resource: repo://apps/backend/src/lib/identity/device-login.ts
  - id: openwiki-source-40a4731b3cc4c85ec13d20c1
    resource: repo://apps/backend/src/lib/identity/mfa-codes.ts
  - id: openwiki-source-140a16a6902300d848ed722a
    resource: repo://apps/backend/src/lib/identity/mfa.test.ts
  - id: openwiki-source-009b412a924b1354b3a01884
    resource: repo://apps/backend/src/lib/identity/mfa.ts
  - id: openwiki-source-41ba660481028b01ab4a639c
    resource: repo://apps/backend/src/lib/identity/password.test.ts
  - id: openwiki-source-c099dd29c0f3a0da48740c0b
    resource: repo://apps/backend/src/lib/identity/password.ts
  - id: openwiki-source-fcefe852e6cdf6a154335ef4
    resource: repo://apps/backend/src/lib/identity/sessions.ts
  - id: openwiki-source-208db8b51c9dd67e96cb497f
    resource: repo://apps/backend/src/lib/identity/step-up.ts
  - id: openwiki-source-16b94cddb40048adefc4d3b4
    resource: repo://apps/backend/src/lib/identity/teams.ts
  - id: openwiki-source-349772c662c0e436092aa2cd
    resource: repo://apps/backend/src/lib/identity/token.ts
  - id: openwiki-source-ab6ea586f24c17ff0fe843e5
    resource: repo://apps/backend/src/lib/identity/types.ts
  - id: openwiki-source-786e324c4ecd773c55b6843e
    resource: repo://apps/backend/src/mexerica/plugins/private-bots.mongo.test.ts
  - id: openwiki-source-a3cbd27cf204cb9444a6377d
    resource: repo://apps/backend/src/middleware/auth/core.ts
  - id: openwiki-source-c351a3cb318d65e31b544c4d
    resource: repo://apps/backend/src/routes/auth-mfa.ts
  - id: openwiki-source-e98b3c94c88be1093f55179e
    resource: repo://apps/backend/src/routes/cli-auth.ts
  - id: openwiki-source-bfdf74320e03fc39967e0cbc
    resource: repo://apps/backend/src/routes/team-mcp-step-up.test.ts
  - id: openwiki-source-c2f8dd664045b690ed5df150
    resource: repo://apps/backend/src/routes/team-role-capabilities.test.ts
  - id: openwiki-source-203c8951252a73866787ecfe
    resource: repo://apps/backend/src/routes/teams/invitations.ts
  - id: openwiki-source-68d7b1ac2618c27e31077452
    resource: repo://apps/desktop/src/types/team-role-capabilities.ts
  - id: openwiki-source-2dab4077997cdcacda6ea0d2
    resource: repo://apps/desktop/src/views/members/memberRows.test.ts
  - id: openwiki-source-b498bfcd4c5ca259551f29a9
    resource: repo://apps/desktop/src/views/settings/twoFactorAvailability.test.ts
  - id: openwiki-source-613037661040242eccf88a0f
    resource: repo://apps/ios/tests/MexericaTwoFactorAvailabilityTests.swift
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Authentication, identity and teams

Identity code lives in `apps/backend/src/lib/identity/`, the request guards in
`apps/backend/src/middleware/auth/`, and the HTTP surface in
`apps/backend/src/routes/auth*.ts`, `routes/cli-auth.ts` and `routes/teams/`.
Everything is scoped to a **team**: sessions, skills, memory, integrations and
runtimes all belong to one.

## Bearer tokens the backend accepts

Every authenticated request carries `Authorization: Bearer <token>`.
`requireAuth` (`middleware/auth/core.ts`) recognises three kinds:

| Token           | Shape                    | Issued by                               | Lifetime                                               | Notes                                                                                                                        |
| --------------- | ------------------------ | --------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Sign-in session | opaque, prefix `nus_`    | any sign-in                             | 14 days idle, 30 days absolute                         | one row per sign-in in `user_sessions`; only the SHA-256 is stored; signing out deletes the row (`lib/identity/sessions.ts`) |
| CLI / bot token | opaque, prefix `nup_`    | device login or `POST /auth/cli-tokens` | `personal`: lapses when unused; `agent`: until revoked | stored hashed in `cli_tokens`; listable and revocable (`lib/identity/cli-tokens.ts`)                                         |
| Agent-run token | HS256 JWT, `aud: nuphos` | the backend, for a running turn         | ≤ 24 h                                                 | signed with `NUPHOS_JWT_SECRET` (`lib/identity/token.ts`); never given to a sign-in                                          |

`authenticateToken` (`lib/identity/auth.ts`) checks a session first, then the
JWT; the user is loaded with the credential's issue time so a password reset
invalidates older credentials. A JWT-authenticated request is flagged
`agentRun`.

CLI tokens come in two kinds. A `personal` token is a terminal signed in as its
user, with full rights except minting agent tokens and approving device codes,
so a leaked terminal token cannot spread itself. An `agent` token is a named
bot acting for its user inside one team: its messages are attributed to the bot
"via" the user, and it cannot manage tokens, the account, membership or billing.
`cliTokenDenied` enforces those limits per method and path, and a team-scoped
token runs the request inside that team (`runInTokenTeamScope`).

## What `requireAuth` checks

1. Bearer header present and the token resolves to a user, else `401`.
2. Limited principals (CLI tokens, agent runs) are refused on routes they may
   not call (`403 cli_token_forbidden`).
3. **Step-up**: on sensitive routes a normal session must have been verified in
   the last 10 minutes — at sign-in or by `POST /auth/mfa/reauth`
   (`lib/identity/step-up.ts`). Connector bindings (AWS, GCP, GitHub, databases
   and many more) are among the step-up routes. Creating or editing a team MCP
   server requires a human session. With MFA enabled it uses the same 10-minute
   check and MFA challenge as other connector bindings; a signed-in account
   without MFA receives no extra challenge. CLI tokens and agent runs cannot
   create or edit these servers, even though newer checks are waived for them
   on some other step-up routes.
4. **AI consent**: when the client sends `x-nuphos-ai-consent-version`, the user
   must have accepted that notice before using AI routes (auth, push-device
   registration and abort/cancel routes are exempt).
5. It stores `userId`, `user`, `authToken`, `sessionId`, `cliToken` and
   `agentRun` on the Hono context for handlers.

## Sign-in methods

`routes/auth.ts` mounts the public flows:

- **Email code**: `POST /auth/email/request-code` and `/auth/email/verify-code`.
  Sending codes needs an email provider; self-hosted deployments without one use
  the `mexerica-admin` tool to print codes (see
  [Self-hosting](../operations/self-hosting-deployment.md)).
- **Password**: `/auth/password/sign-in` and `/auth/password/set`.
  Password sign-in keeps enforcing its request limit if Redis is unavailable.
  The backend counts attempts locally until shared counting resumes.
- **Google / social**: `/auth/google/sign-in` and `routes/auth-social.ts`
  (`/auth/social/:provider/start`, `/auth/social/session`). OIDC helpers live in
  `lib/identity/google.ts` and `oidc.ts`.
- **Native app handoff**: `/auth/native/session`, `/delivery` and `/redeem` let
  a web sign-in hand a session to the desktop or mobile app.
- **Device join**: `/auth/devices/join` registers a computer with a join token.

Session management (`routes/auth-sessions.ts`) lists and revokes sign-ins;
sign-in alerts and the signup source are recorded in `sign-in-alert.ts` and
`signup-source.ts`.

### MFA

`routes/auth-mfa.ts` and `lib/identity/mfa*.ts` implement optional second
factors: TOTP (setup/confirm), recovery codes and WebAuthn passkeys
(`mfa-passkeys.ts`, `webauthn.ts`). Turning MFA on or changing factors requires a
recent verification. With MFA enabled, sign-in itself requires the second factor
(`/auth/mfa/verify`). Check `available` separately from `enabled`: a server
without the required storage cannot offer enrollment. Authenticator setup uses
the Mexerica issuer. The setup image is optional: only a configured HTTPS
icon is included. Self-hosted installations omit it by default.

Desktop, iOS and Android disable **Turn on** when `available` is false. A
missing field on older servers permits an attempt. If setup reports
`credential_key_unavailable`, the clients disable further attempts for that
visit and show a localized explanation rather than server configuration names.
This controls enrollment, not verification of an already enabled factor.

### Device login for terminals

`lib/identity/device-login.ts` implements RFC 8628 for the CLI: the terminal
calls `POST /auth/device` and polls `POST /auth/device/token` with a secret device
code, while showing a short user code. A signed-in person types that code on the
approval page (`/auth/device/approve`), sees which machine asked, and approves it
as themselves or as a named agent; the next poll mints a CLI token. Codes are
short-lived, single-use, never delivered in a link, and guessing is
rate-limited per approving user. See [CLI](../clients/cli.md).

## Teams, roles and invitations

Team roles are `ADMINISTRATOR`, `EDITOR` and `VIEWER` (`lib/identity/types.ts`).

Desktop's member and invitation screens use one capability list to show
what each role can and cannot do. Viewers may query team databases but
cannot use cloud, Kubernetes or Git credentials. Editors can use those
credentials but cannot manage members. Administrators can manage members
subject to the role-change restrictions below. The backend tests compare
the displayed minimum role with the actual route and handler checks.

Team-scoped routes compose two guards from `middleware/auth/core.ts`:

- `requireTeamMember()` validates the `:teamId` param, loads the membership and
  sets `teamId`, `teamRole` and `team`, or answers `403`.
- `requireTeamRole(...roles)` admits only the listed roles. The gate exposes
  `teamRoles` so a route-table test can check every route's gate statically.

`updateTeamMemberRole` (`lib/identity/team-roles.ts`) refuses to change the
owner, your own role, or the last administrator. Invitations
(`lib/team-invitations.ts`, `routes/invitations`) are addressed to a normalised
email with a role and land on `/invite` (an unauthenticated landing page that
deep-links into the app). Removing a member and account deletion are handled in
`team-removal.ts` and `account-deletion.ts`; departing members' bindings are
reassigned by `lib/byos/departing-member.ts`.

Binding-level access (who may use a connected account) is a separate layer in
`middleware/auth/binding-access.ts`; see
[Connected accounts, connectors and credentials](integrations-and-credentials.md).

Before sending an invitation or adding a member, the backend checks whether
a team-wide room would expose a [private plugin Bot](integrations-and-credentials.md#keeping-plugin-bots-private).
Restrict the room before retrying. The check defers membership if it cannot
verify the room set and limits notices to the team owner to one per day.

## Related

- How Desktop stores its session and picks a backend:
  [Desktop endpoint and sign-in](../desktop/api-endpoint-and-sign-in.md).
- Where `NUPHOS_JWT_SECRET` and other env vars are read:
  [Backend bootstrap and configuration](server-bootstrap-and-config.md).
