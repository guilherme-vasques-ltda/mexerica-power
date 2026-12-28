import assert from 'node:assert/strict'
import test from 'node:test'
import { exposeDockBrowserTabs } from '../../app/workspace/store/dockBrowserTabs.ts'
import { createWorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'
import { hydrateWorkspaceState } from '../../app/workspace/store/workspaceStorePersistence.ts'
import { serializeWorkspace } from '../../app/workspacePersistence.ts'
import { createWorkspaceTabFromNavigation } from '../../app/workspaceTabFactory.ts'
import { emptyNavigation } from '../../lib/app-routes/parseShared.ts'
import { openPages, savePages } from './dock.ts'
import { cleanUrl, previewLinks, readLinks } from './library.ts'

test('imports deduplicate, skip non-web destinations and strip private query and fragment data', () => {
  const input = readLinks(
    JSON.stringify({
      'Browser History': [
        { url: 'https://example.org/orders?page=2&code=private#key', title: 'Store' },
        { url: 'file:///tmp/photo' },
        { url: 'https://example.org/orders?page=2' },
        { url: 'https://example.org/oauth/callback' },
      ],
    }),
    true,
  )
  const first = previewLinks([], input)

  assert.deepEqual(first, {
    links: [{ url: 'https://example.org/orders?page=2', label: 'Store' }],
    duplicates: 1,
    skipped: 2,
  })
  assert.equal(previewLinks(first.links, input).links.length, 0)
  for (const url of [
    'data:text/html,x',
    'about:blank',
    'https://user@example.org',
    'https://example.org/login',
    'https://example.org/mexerica-storage/objects/preview.ticket',
    'file:///example',
  ])
    assert.equal(cleanUrl(url), undefined)
})

test('only the named profile restores its pages, in order with sound, zoom and active page, no Bot access', () => {
  const teamId = 'cccccccccccccccccccccccc'
  const make = (url: string) =>
    createWorkspaceTabFromNavigation(
      emptyNavigation({ kind: 'team', teamId }, 'team.browser', { browserUrl: url }),
    )
  const work = { id: 'north', kind: 'work' } as const
  const tab = make('https://example.org/orders?code=private')

  tab.browserProfile = work
  tab.browserZoom = 1.4
  const temp = make('https://temp.example')

  temp.browserProfile = { kind: 'temporary', id: 'temporary' }
  const bot = make('https://bot.example')

  bot.browserProfile = { kind: 'bot', id: 'bot' }
  const strip = serializeWorkspace([make('https://personal.example'), tab, temp, bot], tab.id)

  assert.ok(strip)
  assert.equal(strip.tabs.length, 2)
  assert.doesNotMatch(JSON.stringify(strip), /private|temp\.example|bot\.example/u)
  const store = createWorkspaceStore(hydrateWorkspaceState({ chat: strip }))
  const original = store.getState().buckets.chat.tabs[1]

  assert.deepEqual(original.browserProfile, work)
  assert.equal(original.browserZoom, 1.4)
  Object.assign(globalThis, { window: {} })
  const dispose = exposeDockBrowserTabs({ userId: 'owner', ...store })

  try {
    const group = savePages(original.id, work)

    assert.equal(group.length, 1)
    openPages(original.id, work, [
      ...group,
      { url: 'https://example.org/b', label: 'B', muted: true },
    ])
    const bucket = store.getState().buckets.chat

    assert.equal(bucket.activeTabId, bucket.tabs[2].id)
    const restored = savePages(bucket.tabs[2].id, work)

    assert.equal(restored.length, 3)
    assert.equal(restored[2].muted, true)
    assert.equal(restored[1].zoom, 1.4)
    assert.equal(restored[2].url, 'https://example.org/b')
  } finally {
    dispose()
  }
})
