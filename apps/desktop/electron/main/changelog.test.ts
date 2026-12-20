// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, beforeEach, mock, test } from 'node:test'

import type * as ChangelogModule from './changelog.ts'

let lang = 'en'
let status = 200
const requested: string[] = []
let finish: ((response: Response) => void) | undefined
let delayed = false
const feed = {
  version: 1,
  entries: [
    {
      slug: 'test',
      title: 'Test',
      summary: 'Test',
      date: '2026-11-19',
      coverUrl: 'https://www.mexerica.app/test.png',
      url: 'https://www.mexerica.app/changelog/#test',
    },
  ],
}
let changelog: typeof ChangelogModule

before(async () => {
  mock.module('electron', {
    namedExports: { app: {}, BrowserWindow: { getAllWindows: () => [] } },
  })
  // A build that has a feed; the shipped switch is covered in mexerica/release-channel.test.ts.
  mock.module('../mexerica/release-channel.ts', { namedExports: { CHANGELOG_ENABLED: true } })
  mock.module('./i18n.ts', { namedExports: { activeLocaleCode: () => lang } })
  mock.module('./i18n-electron.ts', { namedExports: { onMainLocaleChange: mock.fn() } })
  mock.method(globalThis, 'fetch', (url: string) => {
    requested.push(url)

    return delayed
      ? new Promise<Response>((resolve) => {
          finish = resolve
        })
      : Promise.resolve(Response.json(feed, { status }))
  })
  changelog = await import('./changelog.ts')
})

beforeEach(() => {
  requested.length = 0
  status = 200
  delayed = false
})

test('reads the product site feed in the app language, whatever the backend', async () => {
  lang = 'pt-BR'
  await changelog.fetchChangelogOnce()
  assert.deepEqual(requested, ['https://www.mexerica.app/pt/changelog/feed.json'])
  assert.equal(changelog.getChangelogState().kind, 'ready')
})

test('languages without a page of their own read the English feed', async () => {
  lang = 'de'
  await changelog.fetchChangelogOnce()
  assert.deepEqual(requested, ['https://www.mexerica.app/changelog/feed.json'])
  lang = 'es-AR'
  await changelog.fetchChangelogOnce()
  assert.equal(requested[1], 'https://www.mexerica.app/es/changelog/feed.json')
})

test('a missing feed hides What is new', async () => {
  lang = 'en'
  status = 404
  await changelog.fetchChangelogOnce()
  assert.deepEqual(changelog.getChangelogState(), { kind: 'unavailable' })
})

test('a response after a language change is dropped and the new language is read', async () => {
  lang = 'en'
  delayed = true
  const pending = changelog.fetchChangelogOnce()

  lang = 'pt-BR'
  delayed = false
  finish?.(Response.json({ version: 1, entries: [] }))
  await pending
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(requested, [
    'https://www.mexerica.app/changelog/feed.json',
    'https://www.mexerica.app/pt/changelog/feed.json',
  ])
  assert.equal(changelog.getChangelogState().kind, 'ready')
})
