import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
}

browser.IS_REACT_ACT_ENVIRONMENT = true
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('./AlbumThumbnail', () => ({ AlbumThumbnail: () => null }))
mock.module('./OutputImage', () => ({ OutputImage: () => <button type="button">View</button> }))

const { createRoot } = await import('react-dom/client')
const { writeAccountStorage } = await import('../../app/accountStorage')
const { WorkImageAlbum } = await import('./WorkImageAlbum')
const now = Date.now()
const stamp = (offset: number) => new Date(now + offset).toISOString()
const parent = {
  id: 'one',
  sessionId: 'work',
  groupId: 'parent-group',
  source: 'Parent work',
  fileName: 'original.png',
  expiresAt: stamp(60_000),
  receivedAt: stamp(-5000),
  contentType: 'image/png',
}
const child = {
  ...parent,
  id: 'two',
  sessionId: 'child',
  source: 'Direct subtask',
  fileName: 'recent.png',
  receivedAt: stamp(-1000),
}

test('groups authorized images by conversation, marks arrivals and pages to the source', async () => {
  const host = document.createElement('div')

  document.body.append(host)

  const root = createRoot(host)
  const requests: unknown[] = []
  const opened: string[] = []
  const next = 'next-page'

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      mexericaWorkImages: async (team: string, work: string, cursor: string | undefined) => {
        requests.push([team, work, cursor])

        return cursor
          ? { images: [child], next: null, readAt: stamp(0) }
          : { images: [parent], next, readAt: stamp(0) }
      },
    },
  })
  writeAccountStorage(
    JSON.stringify(['work-image-album', 'owner', 'team', 'work']),
    JSON.stringify({ first: now - 3000, seen: {} }),
  )
  const button = (label: string, scope = document.body) => {
    const found = [...scope.querySelectorAll('button')].find((item) => item.textContent === label)

    assert.ok(found, label)

    return found
  }
  const settle = async (expected: string) => {
    for (let i = 0; i < 30 && !document.body.textContent?.includes(expected); i += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 15)))
    assert.match(document.body.textContent ?? '', new RegExp(expected))
  }

  try {
    await act(async () =>
      root.render(
        <WorkImageAlbum
          teamId="team"
          sessionId="work"
          userId="owner"
          onOpenSession={(id) => opened.push(id)}
        />,
      ),
    )
    assert.deepEqual(requests, [])
    await act(async () => button('Image album').click())
    await settle('original.png')
    assert.doesNotMatch(document.querySelector('section')?.textContent ?? '', /New/)
    await act(async () => button('Load more').click())
    await settle('recent.png')
    const section = [...document.querySelectorAll('section')].find((item) =>
      item.textContent?.includes('Direct subtask'),
    )!

    assert.match(section.textContent ?? '', /recent\.pngNew/)
    await act(async () => button('Open conversation', section).click())
    assert.deepEqual(opened, ['child'])
    assert.deepEqual(requests, [
      ['team', 'work', undefined],
      ['team', 'work', next],
    ])
  } finally {
    await act(async () => root.unmount())
    host.remove()
    await dom.happyDOM.close()
  }
})
