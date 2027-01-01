<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Nuphos Desktop — project rules

## Design system

Read the root [`DESIGN.md`](../../DESIGN.md) and the `design/` file of the screen you change; update them in the same PR.

## What CI fails on most

- **300 lines per file**, blank lines and comments included (tests exempt). Check `wc -l` first and move a cohesive part to a new file beside it.
- **Layers:** `electron/` does not import from `src/`. A type both use lives in `shared/`.
- **Locale files:** all 21 languages, keys sorted (`node scripts/sort-locales.mjs`).
- **Tests:** `*.test.tsx` uses `bun:test`, one file per process (`bun test src/x/Y.test.tsx`); `*.test.ts` uses `node:test`. A new import in a component breaks the tests that mock that module without the new name.
- **Approvals:** a change to a card, a request or a rule about who is asked runs `bun run check:approvals` at the root. A new way to hide or skip one goes in `apps/backend/src/mexerica/approval-cases/`.

## Screens that load data

- Loading, failed and empty are three different states. A failed read says so and offers a retry.
- Urdu reads right to left: `ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`/`text-end`, never left/right.

## Components

- **Always prefer Base UI (`@base-ui/react`) components.** Before building any
  UI element, check whether Base UI provides it.
- If Base UI does not have it, try to compose it from existing components in
  this repo (e.g. `src/components/ui/*`).
- Only if that is also impossible, create the smallest component that does the
  job, from the design tokens, and say so in the PR.
- Never restyle a native control in a view: dropdowns use `AppSelect`, toggles
  `Switch`, filled actions `Button`, dialogs `Modal`. `primitiveGuard.test.ts`
  fails CI on a raw `<select>`, `role="switch"` or filled rounded `<button>`.

## Icons

- Use `lucide-react` across Desktop views and components (the sidebar uses `SidebarNavItem` / `SidebarNavIcon` with Lucide). Do not add Font Awesome imports in `.tsx`.

## Error handling / UI feedback

- Surface user-facing errors through the global **toast**, never as inline UI
  (no error box under a button, no inline error text). The helpers live in
  `src/components/ui/toast.ts`.
- **Caught errors go through `toast.apiError(title, err)`** — pass the raw
  caught value, never a pre-formatted message. Error toasts are whitelist-only:
  only backend-authored business errors (structured `{code, message}` via the
  atlas sentinel) are shown; network/transport/unexpected errors are suppressed
  and only counted in usage data, without their text. Never build the description yourself with
  `parseAtlasError(e).message` / `e.message` — that bypasses the whitelist.
- **Where a person typed or attached something, pass `fallback`** (usually
  `t('Check your connection and try again.')`), so a save that got no answer
  from the server says so instead of failing silently.
- `toast.error(title, description?)` is only for **hand-authored** messages
  (validation feedback, local failures with a message you wrote yourself).
  `src/lib/toastErrorGuard.test.ts` fails CI if a `toast.error` description is
  built from a caught error.
- The `<ToastProvider>` is mounted once at the app root in `src/main.tsx`. The
  toast manager is global, so non-component code (e.g. API catch blocks) can
  call `toast.apiError(...)` too.

## Data fetching

Backend reads in the renderer go through TanStack Query (#2181); move a screen
over when you touch its loading code.

- The client and its defaults live in `src/lib/query/client.ts`: a read is
  retried once, and only when it got no answer; writes are never retried; a
  hidden window does not poll, focus refreshes what went stale.
- Build keys with `queryKeys` in `src/lib/query/keys.ts`. A key starts with its
  scope (`['team', teamId, ...]`) so one `invalidateQueries` refreshes it all.
- Each domain exports `queryOptions` helpers (`src/lib/query/team.ts`); views
  call `useQuery(helper(...))` and never write a key inline. Outside React, use
  `queryClient.query(helper(...))`.
- Writes use `useMutation`, then invalidate or `setQueryData` the narrowest key.
- One hook per resource wraps `useQuery({ queryKey, queryFn, refetchInterval })`
  and every reader calls it. TanStack dedupes the reads, and each update re-arms
  every reader's timer, so readers at the same interval poll about once a cycle.
- Do not add another `useEffect` + `useState` loader, module-level promise
  cache, `sharedPoll`, `useWatchedList`, `useSilentRefresh` or `usePolledList`.
- Streams (agent SSE, WebSockets, Kubernetes watches, terminals) and local IPC
  stay outside the query cache.
