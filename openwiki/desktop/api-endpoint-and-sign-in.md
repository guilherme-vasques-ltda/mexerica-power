---
type: subsystem
title: Desktop backend endpoint selection and sign-in
description: How Mexerica Desktop chooses which backend server to talk to (apps/desktop/electron/api-endpoint.ts — launch-time NUPHOS_API_URL, the endpoint saved on the sign-in screen, or the built-in default), how the account context pairs backend and token, how sign-in works and where tokens are stored, and how backend WebSockets follow the system proxy.
tags: [desktop, electron, api-endpoint, self-hosting, auth, sign-in]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T03:52:41.325Z
sources:
  - id: openwiki-source-c2e1a2309741d1ec817059b6
    resource: repo://apps/backend/src/mexerica/identity.json
  - id: openwiki-source-20fb6a5a8e4b948854e5a1c5
    resource: repo://apps/desktop/electron/api-endpoint.test.ts
  - id: openwiki-source-cb65cab512adc293f83d9fac
    resource: repo://apps/desktop/electron/api-endpoint.ts
  - id: openwiki-source-53eeb8fe704e571bedb43050
    resource: repo://apps/desktop/electron/auth-session.ts
  - id: openwiki-source-931a6d81cfb9329200ebe35e
    resource: repo://apps/desktop/electron/auth.ts
  - id: openwiki-source-f6ab989e635b20777607d1e6
    resource: repo://apps/desktop/electron/auth/passkey-ceremony.ts
  - id: openwiki-source-1e2c1d54ae696a4005b981b0
    resource: repo://apps/desktop/electron/auth/passkey.ts
  - id: openwiki-source-3f7dabbab332a5d424fcfb42
    resource: repo://apps/desktop/electron/auth/token-store.ts
  - id: openwiki-source-553908250cc4e9b4ed5c39e6
    resource: repo://apps/desktop/electron/backend-socket.ts
  - id: openwiki-source-61a6799ae5bdf4d3bcc73959
    resource: repo://apps/desktop/electron/cli-config-path.ts
  - id: openwiki-source-a35813ba7a5e695122ebf2c8
    resource: repo://apps/desktop/electron/main/channels-app.ts
  - id: openwiki-source-9451bc17a801d505d2e2a182
    resource: repo://apps/desktop/src/app/startupAuth.ts
  - id: openwiki-source-db43bb25e29503a7eb7d5310
    resource: repo://apps/desktop/src/components/MfaCodeForm.tsx
  - id: openwiki-source-3c58873199e5508e22046ce5
    resource: repo://apps/desktop/src/components/sidebar/sidebarModeStore.ts
  - id: openwiki-source-6c47f34decd58e56de9784fb
    resource: repo://apps/desktop/src/components/sidebar/swipe-gesture.ts
  - id: openwiki-source-2b4c09481fa7167b54404e13
    resource: repo://apps/desktop/src/lib/passkeyFailure.ts
  - id: openwiki-source-e5d71bc94f9bd1b7e8522396
    resource: repo://apps/desktop/src/mexerica/availability.ts
  - id: openwiki-source-425b9bdc55daa7f7eabd539f
    resource: repo://apps/desktop/src/mexerica/security/PasskeysBlock.tsx
  - id: openwiki-source-a2c970be6052f1c29523740b
    resource: repo://apps/desktop/src/mexerica/security/twoStepText.ts
  - id: openwiki-source-3f2bb0ba375b27023b7758ad
    resource: repo://apps/desktop/src/mexerica/security/TwoStepVerification.tsx
  - id: openwiki-source-45d9b3c65a343567ea171ac0
    resource: repo://apps/desktop/src/views/settings/twoFactorAvailability.ts
  - id: openwiki-source-c7cd6cc0de438eeb840c9280
    resource: repo://brand/local-paths.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Desktop backend endpoint selection and sign-in

Desktop can talk to its built-in backend or to any other one. The decision is made
in the Electron **main process**, and the renderer never builds backend URLs
itself.

## How the app chooses its server

`apps/desktop/electron/api-endpoint.ts` decides the backend when the module
loads, in this order:

1. **Launch-time `MEXERICA_API_URL`** (or the legacy `NUPHOS_API_URL` or `ATLAS_API_URL`)
   from the environment. `bun run dev` sets it to the local backend
   (`scripts/dev-desktop.ts`), so a dev build never falls through to the built-in backend.
2. **The endpoint saved from the sign-in screen**, read from a file next to the
   CLI's sign-in: `<cli config without .yaml>.api-url`, e.g.
   `~/.config/mexerica/cli.api-url`. Because the path derives from
   `CLI_CONFIG_PATH` (`cli-config-path.ts`, overridable with
   `NUPHOS_CLI_CONFIG`), `bun run dev`'s `cli.dev.<instance>.yaml` gets its own
   saved endpoint and never shares one with the installed app. The CLI reads the
   same file, so both clients use the endpoint chosen on Desktop's sign-in screen.
3. **The built-in backend**, `https://api.mexerica.app` (`DEFAULT_API_URL`).

<!-- openwiki: mermaid parse failed and this diagram was converted to a text fence so it does not break rendering. Fix the diagram source and restore the mermaid fence. Parser error: Heuristic: an unescaped angle bracket inside a label breaks rendering; rephrase the label. -->

```text
flowchart TD
  A{MEXERICA_API_URL, NUPHOS_API_URL or<br/>ATLAS_API_URL set at launch?} -- yes --> L[use launch-time URL]
  A -- no --> B{saved .api-url file<br/>next to cli.yaml?}
  B -- yes --> S[use saved origin<br/>and mirror it into NUPHOS_API_URL]
  B -- no --> C[https://api.mexerica.app]
```

The chosen value is mirrored into `process.env.NUPHOS_API_URL` so helper
processes the app spawns (the local runtime, CLIs) inherit it, and is handed to
`authSession.start(...)`.

### Public functions

- `apiUrl()` — the current backend origin, read from the account context.
- `isNuphosCloud()` — whether the app is on the built-in backend: compares the
  hostname (case- and trailing-dot-insensitive, any port) with that of
  `DEFAULT_API_URL`.
- `deviceRegistrationAllowed(dev)` — a **dev** window may use the built-in
  backend but must not advertise its computer there; the installed app always
  may.
- `setApiUrl(raw | null)` — saves a new endpoint (only its origin is kept; it
  must be `http(s)`) or, with `null`, deletes the saved file and restores the
  launch-time URL (the built-in one when the app was launched without one) and moves
  the auth session to it.
- `saveBackend(api)` and `useAccount(api, token, userId)` — used by sign-in to
  persist a backend and activate an account on the backend that issued its token.

`api-endpoint.test.ts` covers these rules: resetting returns to the launch-time
endpoint, dev devices stay off the built-in backend regardless of hostname casing
or port, and
listeners are notified only after the new endpoint takes effect.

### Changing servers from the UI

The sign-in screen's "Self-hosted? Set API endpoint" link calls the
`app:setApiEndpoint` IPC channel (`electron/main/channels-app.ts`), which runs
`auth.changeBackend(url)`. A sign-in belongs to the backend that issued it, so
changing backends **parks** the current account (it stays signed in there,
waiting in the account list) and the new backend starts signed out; the old token
is never sent to the new server.

## The account context

`electron/auth-session.ts` keeps the main process's single view of who is signed
in and where. An `AccountContext` is immutable and holds `epoch`, `api`, `token`,
`userId` and an `AbortSignal`:

- every transition — login, logout, a probe that finds the token rejected, a new
  endpoint — replaces the context and notifies subscribers;
- work takes one context and uses its backend, token and signal together, so a
  sign-out or account switch aborts it with `AccountChangedError` instead of
  letting work started as one account finish as another;
- `moveTo(api)` ends the session when the backend changes, because a token is
  only valid on its issuing backend.

This is why every backend call in the main process (for example the chat stream
in `agent/chat-attempt.ts`) reads `account.api` from the context rather than a
global URL. The mobile apps apply the same per-token origin pinning
([iOS](../clients/ios.md#backend-endpoint), [Android](../clients/android.md#choosing-the-backend)).

The sidebar keeps its page selection per account. Changing accounts opens
Bots in the current window instead of restoring another account's Tasks;
reloading with the same account keeps the selected page.

## Signing in

`electron/auth.ts` and `electron/auth/`:

- **Browser / social sign-in** follows RFC 8252: a loopback listener's port is
  registered with the backend, the browser goes to the provider with only a
  handle, and the redirect back carries a one-time code exchanged — with a PKCE
  verifier that never leaves the process — for the session over TLS. No session
  token rides a redirect URL.
- **Email code** and **password** sign-in call the backend directly and receive
  the token in the JSON response.
- **MFA**: a sign-in that answers `mfa_required` continues with an authenticator
  or recovery code. Where offered, [passkeys](#passkeys) use the system browser.
- **Multiple accounts**: `listAccounts`, `switchAccount` and per-account sign-out;
  switching activates an account on the backend that issued its token.

Backend-side flows are described in [Authentication](../backend/auth-and-identity.md).

In Settings, `TwoStepVerification` (`src/mexerica/security/`) checks
`canTurnOnTwoFactor` before starting enrollment. A storage refusal disables
**Turn on** and shows localized guidance. See [MFA](../backend/auth-and-identity.md#mfa) for older servers.

### Where the token lives

`desktop.yaml`, a sibling of the CLI's `cli.yaml`, records who is signed in; the
token itself goes to the OS credential store (`auth/token-store.ts`): the macOS
login keychain, Windows Credential Manager or the Linux Secret Service. Desktop
and the CLI each keep their own item, so neither triggers a keychain prompt when
reading its own; a store that refuses the write leaves the token in the file
(mode 0600). Dev builds and tests do not use the credential store.

### Which backend a saved sign-in is sent to

Every sign-in the app saves names the backend that issued its token (`api`), and
a saved sign-in is sent only to that backend, compared by scheme, host and
effective port. One saved with no backend is sent to none, the built-in one
included: it is not listed, switched to, asked about a link's team, adopted from
`cli.yaml`, signed out or revoked. A backend that is blank or not an http(s) URL
counts as no backend. The rule is the same for the account in use
and for the ones waiting, and whatever goes out — a request, a link's team
lookup, the call that ends a session — pairs the saved backend with its own
token, never with the backend in use at that moment
(`electron/mexerica/unnamed-sign-in.ts`, `electron/auth/config.ts`).

Reading `desktop.yaml` never writes it, never moves a token into the credential
store and never ends a session. When Desktop does write the file (a sign-in, a
switch, a sign-out), a sign-in saved with no backend is kept as it was, set aside
in the `accounts` list with the credential-store item it names; it is given no
backend and joins no other account. Two consequences: someone with such a
sign-in signs in again, and another installation sharing the file finds its
account in that list after a write, no longer as the active one.

The credential-store item a set-aside sign-in names is never read, reused or
removed. A new sign-in normally keeps its token in the item named
`<user id>@<backend>`; when a set-aside sign-in already names that item, the new
one takes the next free name (`<user id>@<backend>#2`, then `#3`), the file
records it in `keychainAccount`, and the account keeps the same key in the
account list. The token stays in the file only where no credential store is
usable. An account that names its backend but points at an item a set-aside
sign-in names too is set aside with it, before the credential store is asked:
it is not used and not revoked, both records and the item stay, and the person
signs in again.

The CLI applies the same rule to `cli.yaml` and to the accounts it reads from
`desktop.yaml` (`apps/cli/src/config.rs`, `apps/cli/src/accounts.rs`), and so
does the host `mexerica agent` starts, which takes a token written in `cli.yaml`
only on the backend saved with it
(`electron/main/local-runtime/cli-host-session.ts`). When
`NUPHOS_API_URL` names another backend than the one saved with the sign-in, the
CLI is signed out there and sends the saved token nowhere; `NUPHOS_CLI_TOKEN` is
a credential of its own, sent to the backend the environment or the saved
endpoint names.

## Passkeys

`PASSKEYS_ENABLED` is on in this build. Settings uses it to gate enrollment;
the MFA form also needs a passkey handler and a computer on this device. The main
process checks the switch before opening the system browser. The page the browser
opens is `/passkey` on the product's web domain (`passkeyPageUrl` in
`electron/auth/passkey-ceremony.ts`).
Desktop sends options in the URL fragment and receives
the result through its loopback listener. The app distinguishes cancellation,
an unreadable response, a timeout and an unavailable browser step from other
errors and shows localized guidance.

## Switched off in this build

The main process checks `apps/desktop/src/mexerica/availability.ts`
independently of what a window shows.

- **Adding your own computer**, by SSH or with the one-time command: refused
  before the backend is asked for a pairing credential
  (`electron/atlas/boxes.ts`). Settings shows the option as "Coming soon".

Other switches include public Bot discovery, the Google Cloud option for Antigravity and decision attachments. Check `availability.ts` and server capabilities separately.

## Backend WebSockets and proxies

`electron/backend-socket.ts` is the one way the app opens a WebSocket to its
backend (used for the device runtime tunnel and other live channels). Node's
WebSocket ignores the system proxy, so the module asks Chromium for the PAC
result for the backend URL and dials through it, trying entries in order,
re-resolving so a VPN switched on or off is followed, and keeping one agent per
proxy so an open tunnel is not cut when rules change. A PAC script that never
answers does not keep the computer offline: the first dial proceeds after a wait.
Repeated reconnects report each distinct failure once until a connection
succeeds. Alternating proxy errors therefore remain distinguishable without
producing a new report for every retry.

## Related

- Running against a local backend: [Local development stack](../operations/local-development.md).
- Pointing clients at your own deployment: [Self-hosting](../operations/self-hosting-deployment.md).
- The CLI sharing the saved endpoint: [CLI](../clients/cli.md).
