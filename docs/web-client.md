<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Web client

Mexerica in a browser: the Desktop's screens served as a page, with a small server of its own
between the browser and the API. Off by default. With the variables below unset, nothing about an
installation changes.

## Turning it on

1. Build the files with `pnpm --dir apps/desktop run web:build` and put the content of
   `apps/desktop/dist-web` where the server reads it (`MEXERICA_WEB_FILES`, `/app/web` by default;
   with Compose, the folder named by `MEXERICA_WEB_FILES_DIR`).
2. Give the address its own host, such as `web.example.com`, over HTTPS, pointing at port 19600 of
   the page's server.
3. Set the variables and add `deploy/mexerica/web.compose.yml` to the Compose command:

   ```bash
   cd deploy/compose
   docker compose -f docker-compose.yml -f docker-compose.override.yml \
     -f ../mexerica/web.compose.yml up -d
   ```

   The first time, this restarts Redis and the API once, so choose a quiet moment. Keep the third
   file in every later command, updates and restores included. Without it an installation is not
   changed at all.

| Variable                        | Read by | What it is                                                          |
| ------------------------------- | ------- | ------------------------------------------------------------------- |
| `MEXERICA_WEB`                  | both    | `true` turns the web client on.                                     |
| `MEXERICA_WEB_ORIGIN`           | both    | The page's address, such as `https://web.example.com`.              |
| `MEXERICA_WEB_IP_KEY`           | both    | 32 characters or more. Signs the visitor's address to the API.      |
| `MEXERICA_WEB_SECRET`           | page    | 32 characters or more. Part of the key of the sessions in Redis.    |
| `MEXERICA_WEB_API_URL`          | page    | Where the server reaches the API.                                   |
| `MEXERICA_WEB_API_PUBLIC_URL`   | page    | The API's public address, for signing in with a provider.           |
| `MEXERICA_WEB_STORAGE_ORIGIN`   | page    | The storage's origin, such as `https://files.example.com`.          |
| `MEXERICA_WEB_REDIS_URL`        | page    | Redis (Valkey) by direct address, with the user below.              |
| `MEXERICA_WEB_CLIENT_IP_SOURCE` | page    | As [`CLIENT_IP_SOURCE`](client-ip.md), for the page's own visitors. |
| `MEXERICA_WEB_PORT`             | page    | 19600 by default.                                                   |

The page's server takes nothing from the API's configuration or database.

`MEXERICA_WEB_API_PUBLIC_URL` must be the very address the API builds its provider returns with
(`MEXERICA_AUTH_BASE_URL`), with the same host name. Otherwise the provider's return is refused as
`invalid_state`. With Compose both come from `MEXERICA_PUBLIC_BACKEND_URL`.

## The Redis user

Its own user, limited to its own keys and commands:

```
user mexerica-web on >PASSWORD resetkeys ~mexerica:web:* resetchannels -@all +get +set +getdel +del +hset +hgetall +hdel
```

With `web.compose.yml` it is created when `MEXERICA_WEB_REDIS_PASSWORD` is set. With replicas, write
it in the configuration file of every node. The server does not use Sentinel, which would need the
server's general password: give it the address of the node that takes writes. While Redis is out,
or is a replica that refuses writes, people are asked to try again, and no session is kept in memory.

## What the browser holds

An opaque cookie, `__Host-mexerica`, with a new value at every sign-in. The API's token is sealed in
Redis with a key made from that cookie and `MEXERICA_WEB_SECRET`, and never reaches the page. A
session ends after 12 hours unused or 7 days after sign-in, and is then ended in the API too. A
browser that never comes back leaves its key in Redis for 14 days; the API ends that session by its
own limit (see [Sign-in sessions](sign-in-sessions.md)).

A message that could not go stays in this browser's storage until the server takes it, and goes again
with the same id, so it arrives once. That covers a lost connection, an ended session and a gate in
front of the page, such as a company sign-in, that answers a call with a redirect or its own refusal
page: the message box then offers **Sign in again**. Signing out, or signing in
with another account, erases them.

Signing out holds even when the server cannot be told, as with that gate closed: the browser notes it,
shows the sign-in page from then on, and sends nothing until the server has ended the session.

Signing in works by email code, password and the providers the server offers, with the second
factor on the page. The server passes to the API only the routes listed in
`apps/backend/src/mexerica/web-server/routes.json`, made from the page's code by
`node web/routes.mjs` in `apps/desktop`. A route added to the API stays closed until the list names
it. `web:build` runs `node web/routes.mjs --check` and stops when the list is behind the code: run
the command without `--check`, read the routes it adds and commit them.

## The visitor's address

The page's server signs each request with the address it saw: the method, path, time, a one-time
number and the address. The API takes the address only from a good signature and refuses a bad one.
With several copies of the API, each remembers the numbers it has seen on its own, so a captured
signature could be used once on each within its 60 seconds. It only states the address of that exact
request, and the API still asks for the session.

## Files

The page connects to its own server only. That server reads files of conversations from the object
storage, so the storage needs no change, but the server must reach the address the storage signs
(`MEXERICA_FILE_TRANSFER_S3_PUBLIC_ENDPOINT`). Pictures, video and audio also play from that
address in the browser, which therefore has to reach it over HTTPS and must be told of it:
`MEXERICA_WEB_STORAGE_ORIGIN` is the exact origin in those signed addresses. With Compose it comes
from `ARQUIVOS_S3_ENDPOINT` or `RUSTFS_PUBLIC_URL`. An address that is not one HTTPS origin, or that
many customers share, stops the server at start. Unset, files from the storage do not show.

## Pictures from other sites

The page loads pictures, video and audio only from itself, the API, the storage and Google's profile
pictures. A picture from another site shows as a card with the site's name, and opens in its own tab.
Other sites' pictures in an email show only in the Desktop app.

## Not available in the browser

The Vault and private notes (they open in the computer app), adding a passkey, joining a computer by
command, exporting a team, remote desktops and terminals, and anything that needs this computer's
files or programs. Attaching a file is not there yet, and the page says so. Connecting Grok, Muse or Dots and
making a new private address also belong to the app, because the key they make outlives the browser's
session; the page says so. A computer already connected with the Desktop
app stays there to be chosen.
