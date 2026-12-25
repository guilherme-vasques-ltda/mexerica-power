import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { createChatPreviewRoutes, teamUiCatalog } from './previews-routes'

import type { ChatPreviewSettings, ChatPreviewSettingsStore } from './previews-settings'

function memoryStore(initial: Partial<ChatPreviewSettings> = {}) {
  let settings: ChatPreviewSettings = { linkPreviews: true, maps: true, visuals: true, ...initial }
  const store: ChatPreviewSettingsStore = {
    read: () => Promise.resolve(settings),
    save: (_teamId, next) => {
      settings = { ...settings, ...next }

      return Promise.resolve()
    },
  }

  return store
}

function app(
  store: ChatPreviewSettingsStore,
  who: { role?: string; agentRun?: boolean; cliToken?: boolean } = {},
) {
  const asked: string[] = []
  const mapped: unknown[] = []
  const root = new Hono<{ Variables: Record<string, unknown> }>()

  root.use('*', async (c, next) => {
    c.set('teamId', 't1')
    c.set('userId', 'u1')
    if (who.agentRun) c.set('agentRun', {})
    if (who.cliToken) c.set('cliToken', {})
    await next()
  })
  root.route(
    '/',
    createChatPreviewRoutes(
      async (_c, next) => {
        if (who.role !== 'ADMINISTRATOR') throw new AppError(403, 'forbidden', 'admins only')
        await next()
      },
      {
        store,
        preview: (url) => {
          asked.push(url)

          return Promise.resolve({ url, title: 'Página' })
        },
        map: (pins, zoom) => {
          mapped.push({ pins, zoom })

          return Promise.resolve({
            image: 'data:image/svg+xml;base64,PHN2Zy8+',
            width: 640,
            height: 320,
            zoom: zoom ?? 15,
            attribution: '© OpenStreetMap contributors',
          })
        },
      },
    ),
  )
  root.onError(errorHandler)

  return { root, asked, mapped }
}

const link = `/link?url=${encodeURIComponent('https://example.com/a')}`

describe('chat preview routes', () => {
  test('a member gets the preview the server fetched', async () => {
    const { root, asked } = app(memoryStore())
    const res = await root.request(link)

    expect(await res.json()).toEqual({
      enabled: true,
      preview: { url: 'https://example.com/a', title: 'Página' },
    })
    expect(asked).toEqual(['https://example.com/a'])
  })

  test('with previews off the team gets only the link, and nothing is fetched', async () => {
    const { root, asked } = app(memoryStore({ linkPreviews: false }))

    expect(await (await root.request(link)).json()).toEqual({ enabled: false, preview: null })
    expect(asked).toEqual([])
  })

  test('only https links are asked for', async () => {
    const { root, asked } = app(memoryStore())

    for (const url of [
      'http://example.com/',
      ['javascript', 'alert(1)'].join(':'),
      'https://u:p@example.com/',
    ]) {
      expect((await root.request(`/link?url=${encodeURIComponent(url)}`)).status).toBe(400)
    }
    expect(asked).toEqual([])
  })

  test("a Bot's token cannot use the server to open pages", async () => {
    const { root, asked } = app(memoryStore(), { agentRun: true })

    expect((await root.request(link)).status).toBe(403)
    expect(asked).toEqual([])
  })

  test("the CLI's token cannot use the server to open pages or change the switch", async () => {
    const store = memoryStore()
    const { root, asked } = app(store, { role: 'ADMINISTRATOR', cliToken: true })

    expect((await root.request(link)).status).toBe(403)
    expect(
      (
        await root.request('/settings', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ linkPreviews: false }),
        })
      ).status,
    ).toBe(403)
    expect(asked).toEqual([])
    expect(await store.read('t1')).toEqual({ linkPreviews: true, maps: true, visuals: true })
  })

  test('only an administrator turns previews off', async () => {
    const store = memoryStore()
    const put = (role?: string) =>
      app(store, { role }).root.request('/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ linkPreviews: false }),
      })

    expect((await put('MEMBER')).status).toBe(403)
    expect(await store.read('t1')).toEqual({ linkPreviews: true, maps: true, visuals: true })
    expect((await put('ADMINISTRATOR')).status).toBe(200)
    expect(await (await app(store).root.request('/settings')).json()).toEqual({
      linkPreviews: false,
      maps: true,
      visuals: true,
    })
  })

  test('the switches change one at a time, and an empty or unknown change is refused', async () => {
    const store = memoryStore()
    const put = (body: unknown) =>
      app(store, { role: 'ADMINISTRATOR' }).root.request('/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

    const res = await put({ maps: false })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ linkPreviews: true, maps: false, visuals: true })
    expect((await put({ linkPreviews: false })).status).toBe(200)
    expect(await store.read('t1')).toEqual({ linkPreviews: false, maps: false, visuals: true })
    expect((await put({})).status).toBe(400)
    expect((await put({ maps: 'no' })).status).toBe(400)
    expect((await put({ maps: true, other: true })).status).toBe(400)
    expect(await store.read('t1')).toEqual({ linkPreviews: false, maps: false, visuals: true })
  })

  test('visuals turn off on their own, and an older app that sends no visuals keeps them', async () => {
    const store = memoryStore()
    const put = (body: unknown) =>
      app(store, { role: 'ADMINISTRATOR' }).root.request('/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

    expect(await (await put({ visuals: false })).json()).toEqual({
      linkPreviews: true,
      maps: true,
      visuals: false,
    })
    expect((await put({ maps: false })).status).toBe(200)
    expect(await store.read('t1')).toEqual({ linkPreviews: true, maps: false, visuals: false })
    expect((await put({ visuals: 'no' })).status).toBe(400)
  })
})

const PINS = [
  { lat: -23.5505, lng: -46.6333, label: 'Loja Centro' },
  { lat: -23.5614, lng: -46.6559, label: 'Loja Paulista' },
]
const postMap = (root: Hono<{ Variables: Record<string, unknown> }>, body: unknown) =>
  root.request('/map', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('chat map route', () => {
  test('a member gets the map the server drew', async () => {
    const { root, mapped } = app(memoryStore())
    const res = await postMap(root, { pins: PINS, zoom: 13 })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({
      enabled: true,
      map: {
        image: 'data:image/svg+xml;base64,PHN2Zy8+',
        width: 640,
        height: 320,
        zoom: 13,
        attribution: '© OpenStreetMap contributors',
      },
    })
    expect(mapped).toEqual([{ pins: PINS, zoom: 13 }])
  })

  test('with maps off the team gets no map, and nothing is drawn', async () => {
    const { root, mapped } = app(memoryStore({ maps: false }))

    expect(await (await postMap(root, { pins: PINS })).json()).toEqual({
      enabled: false,
      map: null,
    })
    expect(mapped).toEqual([])
  })

  test('coordinates out of range, too many pins and unknown fields are refused', async () => {
    const { root, mapped } = app(memoryStore())
    const pin = PINS[0]!

    for (const body of [
      { pins: [] },
      { pins: [{ ...pin, lat: 91 }] },
      { pins: [{ ...pin, lng: -180.01 }] },
      { pins: Array.from({ length: 51 }, () => pin) },
      { pins: [pin], zoom: 19 },
      { pins: [pin], url: 'https://example.com/{z}/{x}/{y}.png' },
      { pins: [{ ...pin, url: 'https://example.com/' }] },
    ]) {
      expect((await postMap(root, body)).status).toBe(400)
    }
    expect(mapped).toEqual([])
  })

  test("a Bot's or the CLI's token cannot ask for a map", async () => {
    for (const who of [{ agentRun: true }, { cliToken: true }]) {
      const { root, mapped } = app(memoryStore(), who)

      expect((await postMap(root, { pins: PINS })).status).toBe(403)
      expect(mapped).toEqual([])
    }
  })
})

describe('teamUiCatalog', () => {
  test('drops the link preview block only when the team turned previews off', async () => {
    const ids = ['info-card@1', 'link-preview@1']

    expect(await teamUiCatalog('t1', ids, memoryStore())).toEqual(ids)
    expect(await teamUiCatalog('t1', ids, memoryStore({ linkPreviews: false }))).toEqual([
      'info-card@1',
    ])
    expect(
      await teamUiCatalog('t1', ['info-card@1'], memoryStore({ linkPreviews: false })),
    ).toEqual(['info-card@1'])
    expect(await teamUiCatalog(undefined, ids, memoryStore({ linkPreviews: false }))).toEqual(ids)
  })

  test('drops the map block only when the team turned maps off', async () => {
    const ids = ['info-card@1', 'link-preview@1', 'map@1']

    expect(await teamUiCatalog('t1', ids, memoryStore())).toEqual(ids)
    expect(await teamUiCatalog('t1', ids, memoryStore({ maps: false }))).toEqual([
      'info-card@1',
      'link-preview@1',
    ])
    expect(
      await teamUiCatalog('t1', ids, memoryStore({ maps: false, linkPreviews: false })),
    ).toEqual(['info-card@1'])
  })

  test('when the switches cannot be read, neither block is offered', async () => {
    const broken: ChatPreviewSettingsStore = {
      read: () => Promise.reject(new Error('down')),
      save: () => Promise.resolve(),
    }

    expect(await teamUiCatalog('t1', ['info-card@1', 'link-preview@1', 'map@1'], broken)).toEqual([
      'info-card@1',
    ])
  })
})

test('the team visuals setting gates all interactive drafts and leaves existing status lists alone', async () => {
  const ids = ['status-list@1', 'task-board@1', 'layout-plan@1', 'quantity-estimate@1']

  expect(await teamUiCatalog('team', ids, memoryStore())).toEqual(ids)
  expect(await teamUiCatalog('team', ids, memoryStore({ visuals: false }))).toEqual([
    'status-list@1',
  ])
})
