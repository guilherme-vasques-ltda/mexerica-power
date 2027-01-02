---
type: feature
title: Web client
description: The Mexerica web client — the Desktop screens served as a page in a browser, with a small page server between the browser and the API. Covers what runs where, the switches and the secrets the two sides need, how a browser session is held, which API routes the page may call, and what the browser cannot do.
tags: [web, browser, sessions, redis, desktop, deployment]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-e63774f58f97865d3c4594ea
    resource: repo://apps/backend/src/config/web.ts
  - id: openwiki-source-df477de35d02b0f6e98c95c9
    resource: repo://apps/backend/src/mexerica/web-server/allowed.ts
  - id: openwiki-source-f1db354e6728d1dfdf2e2864
    resource: repo://apps/backend/src/mexerica/web-server/guard.ts
  - id: openwiki-source-14e44b8d46af31ea5ba2352e
    resource: repo://apps/backend/src/mexerica/web-server/headers.ts
  - id: openwiki-source-b3a9ac69a3bfffba1496cf5b
    resource: repo://apps/backend/src/mexerica/web-server/sessions.ts
  - id: openwiki-source-1b9582b370e8885c1bc0a8dd
    resource: repo://apps/backend/src/mexerica/web-server/store.ts
  - id: openwiki-source-a939a9edfe847bf7bed91564
    resource: repo://apps/backend/src/web-server.ts
  - id: openwiki-source-685416f086b2a474e7c1557b
    resource: repo://apps/desktop/web/routes.mjs
  - id: openwiki-source-01c9754c9745831e8de8cf0a
    resource: repo://docs/web-client.md
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:03:46.989Z
---

# Web client

The web client runs Mexerica in a browser. The pages are the Desktop app's
screens, built from `apps/desktop/web/`. A small server sits between the browser
and the API. It serves the built files, passes `/api` calls on to the API, and
keeps each person's sign-in session. The feature is off by default. With its
variables unset, an installation does not change.

The code is in four places:

- `apps/backend/src/web-server.ts` is the entry point. It only starts the page
  server.
- `apps/backend/src/mexerica/web-server/` holds the page server: the sessions,
  the Redis store, the API passthrough, the header and origin rules, and the
  visitor address signing.
- `apps/backend/src/config/web.ts` reads the variables for both the API and the
  page server.
- `apps/desktop/web/` is the page itself: a build with its own entry (`entry.ts`),
  its own route list generator (`routes.mjs`) and stand-ins for the Desktop-only
  modules. `docs/web-client.md` is the operator guide.

## Switches and secrets

The API and the page server read different variables. The guide lists them in a
table. The ones the code checks are below.

| Variable                      | Read by      | What the code does with it                                  |
| ----------------------------- | ------------ | ----------------------------------------------------------- |
| `MEXERICA_WEB`                | API and page | `webConfig` and the entry both default to `false`           |
| `MEXERICA_WEB_ORIGIN`         | API and page | the page's address, without a trailing slash                |
| `MEXERICA_WEB_IP_KEY`         | API and page | must be at least 32 characters                              |
| `MEXERICA_WEB_SECRET`         | page         | must be at least 32 characters                              |
| `MEXERICA_WEB_API_URL`        | page         | required; where the page server reaches the API             |
| `MEXERICA_WEB_STORAGE_ORIGIN` | page         | one HTTPS origin; without it files from storage do not show |
| `MEXERICA_WEB_PORT`           | page         | `19600` by default                                          |

The page server reads `webServerConfig` in `apps/backend/src/config/web.ts`. It
takes nothing from the API's database configuration. The entry,
`apps/backend/src/web-server.ts`, exits at start when `MEXERICA_WEB` is not
`true`. Despite its name, `mexerica/web-server/entry.ts` is the end of a sign-in,
not the start of the server.

The storage origin check is strict. It refuses a host that many customers share,
such as a public object storage service's shared domain, because naming one
would let in anybody's files.

## Main path: a request from the browser

1. The browser loads the built files from the page server. `static.ts` can serve
   only files found at start, so no request names a path on disk.
2. A call to `/api/...` is checked first by `isFromThisPage` in `guard.ts`. It
   needs a header a plain form cannot send, the exact page origin, and the
   browser's own same-origin flag.
3. `apiPath` and `createMatcher` in `allowed.ts` decide whether the route is on
   the passed list. The list is `routes.json`, which the page build writes. A
   route not on the list is refused, and a route added to the API stays closed
   until the list names it.
4. The page server adds the browser's session token from Redis and sends the
   call to the API with the signed visitor address (`client-ip.ts`).
5. The answer goes back through `token-guard.ts`, which holds back any text that
   could be the start of a session token, so a token never reaches the page.

## Browser sessions

The browser holds one opaque cookie, `__Host-mexerica`
(`SESSION_COOKIE` in `sessions.ts`). Its value changes at each sign-in. The
API's token is sealed in Redis with AES-256-GCM (`seal.ts`). The key comes from
the cookie value and `MEXERICA_WEB_SECRET`. A session ends after 12 hours
without use (`IDLE_MS`) or 7 days after sign-in (`ABSOLUTE_MS`). Its key stays in
Redis for 14 days (`KEEP_MS`), so the API can end it by its own limit.

Signing in runs through `sign-in.ts`. Its result is either a session or the
second factor step. The second factor step has its own short cookie of 600
seconds (`MFA_SECONDS`). Every cookie is `__Host-` and for this host only.

`store.ts` is the only code that talks to Redis. Its Redis user is limited to
the keys and commands listed in `REDIS_USER_RULES`. When Redis does not answer,
the store throws `StoreUnavailable`, and the person is asked to try again. No
session is kept in memory.

## The visitor's address

The page server signs the request with the address it saw, the method, the path
and the time. The API accepts that address only from a good signature. The
signature names only the address of one request. The API still asks for the
session. `client-ip.ts` decides what the visitor address is and leaves it empty
when it cannot know it.

## Headers and pictures

`headers.ts` sets the answers of the page server. Its policy allows pictures,
video and audio only from the page itself, the API, the storage and Google's
profile picture hosts (`PROFILE_PICTURES`). It blocks framing by any other page
with `frame-ancestors 'none'`. A picture from any other site shows as a card
with the site's name, and it opens in its own tab.

## Keeping the route list current

`apps/desktop/web/routes.mjs` reads the page's code and writes the route list.
`node web/routes.mjs --check` fails when the list and the code differ, and the
page build runs that check. The fix is to run the command without `--check`,
read the routes it adds, and commit them. Some areas build their addresses piece
by piece. For those, `FAMILIES` in `routes-rules.mjs` passes every route under
the prefix, and `--check` fails when a prefix no longer matches the code.

`apps/desktop/web/protected-paths.ts` and `apps/desktop/web/electron.ts` stand in
for Desktop-only modules, so the page build can read the same code without a
disk or a native shell.

## What the browser cannot do

The guide lists these as available only in the computer app: the Vault and
private notes, adding a passkey, joining a computer by command, exporting a team,
remote desktops and terminals, and anything that needs the computer's own files
or programs. Attaching a file is not yet in the browser. Connecting some providers
also belongs to the app, because the key it makes outlives the browser session.

## What is easy to break

- Adding an API route without running the route list command leaves it closed in
  the browser. That is the intended default, so the check must stay in the build.
- The API and the page must agree on the public address. A mismatch makes a
  provider's sign-in return fail with `invalid_state`.
- The page server must never read the API's configuration or database. It loads
  `config/web.ts` alone.
- The Redis user rules must cover every key and command the store uses. A new
  command needs a matching rule in `REDIS_USER_RULES`.
- The header policy is shared by every answer. Loosening it for one screen
  loosens it for all.

## Related pages

- [Authentication and identity](../backend/auth-and-identity.md) for the sign-in methods the page passes on.
- [Mexerica CLI](../clients/cli.md) for the terminal client.
- [Desktop API endpoint and sign-in](../desktop/api-endpoint-and-sign-in.md) for the Desktop side of the same API.
- [Features index](index.md) lists the other feature pages.
