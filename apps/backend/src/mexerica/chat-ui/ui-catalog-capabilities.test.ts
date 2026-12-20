import { CATALOG_IDS } from '@mexerica/chat-ui'
import { describe, expect, test } from 'bun:test'

import { queuedChatBody, queuedChatContext } from '@/routes/agent/session-queue-body'

import {
  chatUiCapabilities,
  createChatUiRoutes,
  normalizeClientUiCatalog,
} from './ui-catalog-capabilities'

const request = { req: { header: () => null } } as unknown as Parameters<
  typeof queuedChatContext
>[0]

describe('clientCapabilities.uiCatalog', () => {
  test('an app that predates the field announces no block', () => {
    expect(normalizeClientUiCatalog(null)).toBeUndefined()
    expect(normalizeClientUiCatalog([])).toBeUndefined()
    expect(normalizeClientUiCatalog('callout@1')).toBeUndefined()
    expect(normalizeClientUiCatalog({ 0: 'callout@1' })).toBeUndefined()
  })

  test('only the announced blocks are kept', () => {
    expect(normalizeClientUiCatalog(['callout@1'])).toEqual(['callout@1'])
  })

  test('unknown ids, versions this server lacks and junk are dropped, in catalog order', () => {
    expect(
      normalizeClientUiCatalog([
        'sources@1',
        'callout@2',
        'timeline@1',
        42,
        null,
        'callout@1',
        'sources@1',
      ]),
    ).toEqual(['callout@1', 'sources@1'])
    expect(normalizeClientUiCatalog(['timeline@1', 'callout@9'])).toBeUndefined()
  })

  test('a queued message keeps what its sender draws and is admitted announcing it', () => {
    const context = queuedChatContext(
      request,
      'en',
      { clientCapabilities: { localTools: true, uiCatalog: ['info-card@1', 'nope@1'] } },
      undefined,
    )

    expect(context.uiCatalog).toEqual(['info-card@1'])
    const chat = {
      streamId: 'stream-ui',
      message: { id: 'm1', role: 'user' as const, parts: [] },
      locale: 'en',
      localTools: true,
      ...(context.uiCatalog ? { uiCatalog: context.uiCatalog } : {}),
    }

    expect(queuedChatBody('conv-1', 'team-1', chat).clientCapabilities).toEqual({
      localTools: true,
      secretCard: undefined,
      uiCatalog: ['info-card@1'],
    })
  })

  test('a queued message from an older app is admitted without the field', () => {
    const context = queuedChatContext(
      request,
      'en',
      { clientCapabilities: { localTools: false } },
      undefined,
    )

    expect(context).not.toHaveProperty('uiCatalog')
    const chat = {
      streamId: 'stream-old',
      message: { id: 'm2', role: 'user' as const, parts: [] },
      locale: 'en',
      localTools: false,
    }

    expect(queuedChatBody('conv-1', 'team-1', chat).clientCapabilities).not.toHaveProperty(
      'uiCatalog',
    )
  })

  test('the field next to unknown future capabilities changes nothing else', () => {
    const context = queuedChatContext(
      request,
      'en',
      {
        clientCapabilities: {
          localTools: true,
          chartTypes: ['pie'],
          uiCatalog: ['callout@1'],
          futureThing: true,
        } as never,
      },
      undefined,
    )

    expect(context).toMatchObject({
      localTools: true,
      chartTypes: ['pie'],
      uiCatalog: ['callout@1'],
    })
    expect(context).not.toHaveProperty('futureThing')
  })
})

describe('GET /mexerica-chat-ui/capabilities', () => {
  test('announces that the server reads uiCatalog and the blocks it knows', async () => {
    const response = await createChatUiRoutes().request('/mexerica-chat-ui/capabilities')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ uiCatalog: 1, renderUi: 1, catalog: [...CATALOG_IDS] })
    expect(chatUiCapabilities().catalog).toEqual([...CATALOG_IDS])
  })
})
