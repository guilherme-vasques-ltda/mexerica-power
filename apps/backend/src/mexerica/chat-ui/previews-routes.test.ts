import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { createChatPreviewRoutes, teamUiCatalog } from './previews-routes'

import type { ChatPreviewSettings, ChatPreviewSettingsStore } from './previews-settings'

function memoryStore(initial: ChatPreviewSettings = { linkPreviews: true }) {
  let settings = initial
  const store: ChatPreviewSettingsStore = {
    read: () => Promise.resolve(settings),
    save: (_teamId, next) => {
      settings = next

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
      },
    ),
  )
  root.onError(errorHandler)

  return { root, asked }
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
    expect(await store.read('t1')).toEqual({ linkPreviews: true })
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
    expect(await store.read('t1')).toEqual({ linkPreviews: true })
    expect((await put('ADMINISTRATOR')).status).toBe(200)
    expect(await (await app(store).root.request('/settings')).json()).toEqual({
      linkPreviews: false,
    })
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
})
