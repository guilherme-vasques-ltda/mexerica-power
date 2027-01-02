---
type: feature
title: Pages
description: Pages — a page a Bot made, turned into one self-contained file and published on a public address through a gateway that only the server calls. Covers the publish path, the single-file export, the review of public changes, deletion, the monthly count and the Desktop list, with the switches that control each part.
tags: [pages, publishing, export, desktop, moderation]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-9cbadc6dcb63392414974201
    resource: repo://apps/backend/src/config.ts
  - id: openwiki-source-69309de538d975037174f386
    resource: repo://apps/backend/src/config/mexerica-moderation.ts
  - id: openwiki-source-b49f7df50d42cc0fd273b263
    resource: repo://apps/backend/src/config/mexerica-pages.ts
  - id: openwiki-source-aacc6d631e0955ceea6d39d9
    resource: repo://apps/backend/src/mexerica/pages/assemble.ts
  - id: openwiki-source-b9401565ec1c775cf25fc8a6
    resource: repo://apps/backend/src/mexerica/pages/cdn-files.ts
  - id: openwiki-source-a3151986340a21407a4ef4d6
    resource: repo://apps/backend/src/mexerica/pages/delete.ts
  - id: openwiki-source-7a2cfa51334ea55ce556ea25
    resource: repo://apps/backend/src/mexerica/pages/gateway.ts
  - id: openwiki-source-82b8e497372d9bbbb5e28575
    resource: repo://apps/backend/src/mexerica/pages/opener.ts
  - id: openwiki-source-3e6b8dba6edebbe491b72042
    resource: repo://apps/backend/src/mexerica/pages/outcomes/store.ts
  - id: openwiki-source-353f969963efca2b02dd992b
    resource: repo://apps/backend/src/mexerica/pages/publish.ts
  - id: openwiki-source-24ab793ba7dec1a57b96029b
    resource: repo://apps/backend/src/mexerica/pages/review.ts
  - id: openwiki-source-8bb828e39c93e5164dc6540e
    resource: repo://apps/backend/src/mexerica/pages/routes.ts
  - id: openwiki-source-2c33b6e58a4d2e9ff4ce721e
    resource: repo://apps/backend/src/mexerica/prototypes/store.ts
  - id: openwiki-source-ee9496d1c7fb16f0e597828c
    resource: repo://packages/page-export/src/assemble.ts
  - id: openwiki-source-216f8fd282d1c1ae84e48e1c
    resource: repo://packages/page-export/src/cdns.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T03:42:38.805Z
---

# Pages

A page is a file a Bot wrote, usually an HTML document, that a person wants to
share. Pages turns that file into a single, self-contained HTML file and
publishes it on a public address. The person can keep it private or share it
by link. The feature is spread over three places:

- `apps/backend/src/mexerica/pages/` is the server side. It holds the routes,
  the publish flow, the review of public changes, deletion and the outcome notes.
- `packages/page-export/` is a pure TypeScript package. It turns one HTML
  document into one file with everything inline, and it is used by both the
  server and Desktop.
- `apps/desktop/src/mexerica/pages/` is the Desktop list and its dialogs, such as
  the share dialog and the page actions.

The Bot's own file comes from Bot storage (see [Bots](../backend/bots.md)).
The published copy does not depend on that storage once it is online.

## Switches

The feature is on only when the server has a gateway address and key. The
code is `mexericaPagesConfig` in `apps/backend/src/config/mexerica-pages.ts`.

| Variable                      | Default | Effect                                          |
| ----------------------------- | ------- | ----------------------------------------------- |
| `MEXERICA_PAGES_URL`          | none    | the gateway address; it must be `https:`        |
| `MEXERICA_PAGES_KEY`          | none    | the key the server sends to the gateway         |
| `MEXERICA_PAGES`              | `true`  | turns the feature off when `false`              |
| `MEXERICA_PAGE_OUTCOMES`      | `true`  | the outcome notes and their routes              |
| `MEXERICA_PUBLICATION_REVIEW` | `false` | asks before a change to a public page goes live |

Without a valid URL and key, `mexericaPagesConfig` returns `null`. The routes
then answer through `unavailable()`, and the apps do not offer publishing.

## Who can use it

`createPagesRoutes` in `pages/routes.ts` is mounted under the agent router in
`apps/backend/src/routes/agent.ts`. Most routes run `ready(c)`, which calls
`personOnly(c)`. An agent's token is refused. The owner is always the person
who signed in, never a value the app sends. Responses carry
`Cache-Control: private, no-store`.

## Main path: publishing a version

1. The app posts to the page's route with the version number, a `requestId`
   and, optionally, the HTML (`publication` schema, `routes.ts`).
2. When the app sends no HTML (the phones do this), the server builds the file
   itself with `confirmedVersion` in `pages/assemble.ts`. It reads the kept
   version from Bot storage, checks its hash and runs the export.
3. If the app sends a `missing` list, the server compares it with what the
   export now reports. A difference answers `pages_conflict`, so the person
   confirms the real state.
4. `publish` in `pages/publish.ts` sends the file to the gateway through
   `callPages`. `pages/gateway.ts` calls `fetch` once per action, with the
   bearer key and the owner, and a 30 second timeout.
5. The answer is stored on the page as `online: { pageId, pageVersion, version }`.
   A slower answer for an older version never overwrites a newer one (the
   `$nor` filter in `publishVersion`).

The page record is kept in `mexerica_prototypes`. A publication is the
`online` part of that record. The Bot's files stay in Bot storage.

## One file, no live loads

`assemblePage` in `packages/page-export/src/assemble.ts` inlines the libraries,
styles, fonts and images a page loads. It writes a Content-Security-Policy that
allows nothing to load: `default-src 'none'`, `connect-src 'none'`,
`form-action 'none'`. Fetched files come only from the origins in
`packages/page-export/src/cdns.ts`: three CDN hosts. A script that calls the
network at run time cannot be saved ahead, so the export reports it as
`live_data` in `missing`.

Limits are set in `apps/backend/src/mexerica/pages/cdn-files.ts`. One page may
load 2 MB in total (`MAX_PAGE_BYTES`), at most 60 files, and follows at most four
redirects. Each hop is checked before the request, and credentials in a URL are
refused.

## Review of public changes

With `MEXERICA_PUBLICATION_REVIEW=false`, `publish` in `pages/publish.ts` publishes
at once. With it on, the changes that reach the public are held:

- A new share of a private page is sent to review with `requestShare`
  (`pages/review.ts`). The record's `publicationReview` is set to `pending`.
- An update to a page that is already shared by link is sent to review with
  `requestUpdate`, and the live version stays as it was until the decision.
- A repeated request with the same `requestId` returns the same review
  (`replayUpdate`). A different body with the same id answers
  `pages_idempotency_conflict`.

`pageReviewSummary` in `pages/review-status.ts` turns a review into what the app
shows. The decision states and rejection reasons come from
`mexerica/publication-review/state`.

## Deletion

`deletePage` in `pages/delete.ts` runs only when the gateway can purge a page
(`purges` in its answer). It first checks that no other page uses the same
files. It then writes `deletingPage` on the record, asks the gateway to purge
the page, moves the page's files to the trash and deletes them, and finally
removes the record. A second attempt after a failure is safe because the
`deletingPage` marker is kept until the end.

## Monthly count and list

`publicationsOf` in `pages/publish.ts` lists every online page with the month's
usage. The month starts at midnight in São Paulo (`renewsAt`). The Desktop list
in `apps/desktop/src/mexerica/pages/MyPages.tsx` reads it through
`usePagesList`. `pageExposure` in `page-exposure.ts` labels each page as
`public`, `pending`, `private`, `expired` or `deleting`.

## Outcome notes

With `MEXERICA_PAGE_OUTCOMES` on, a person can record what a page was for. The
notes are kept in `mexerica_page_outcomes` (`pages/outcomes/store.ts`). The
server records a count before a change and again 14 and 28 days later (`DAYS` in
`pages/outcomes/policy.ts`), and keeps the relative change (`relative`). Reminders
come from `pages/outcomes/reminders.ts`.

## What is easy to break

- Any new route must keep `personOnly` and the owner from the sign-in. The
  owner check must never be skipped.
- The export policy and the CDN list must change together. A new CDN needs a
  review of what it can serve before it joins `SANDBOX_CDNS`.
- The `missing` list is a contract with the apps: the texts in `TEXTS` in
  `pages/assemble.ts` must match the words the apps show.
- Deletion and publication both lock the record with `writePrototype`. Skipping
  that lock lets a publish and a delete race.
- A change to `publicationReview` affects what reaches the public, so it is
  checked before each release that touches the review flow.

## Related pages

- [Bots](../backend/bots.md) for where a page's source comes from.
- [Data model and persistence](../backend/data-model-and-persistence.md) for how `mexerica_prototypes` and other collections are named.
- [Agent chat UI](../desktop/agent-chat-ui.md) for where artifacts are shown in Desktop.
- [Features index](index.md) lists the other feature pages.
