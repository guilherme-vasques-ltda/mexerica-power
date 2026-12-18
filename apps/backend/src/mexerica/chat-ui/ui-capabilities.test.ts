import { describe, expect, test } from 'bun:test'

import { queuedChatBody, queuedChatContext } from '@/routes/agent/session-queue-body'

import { chatUiCapabilities, normalizeClientUiCatalog } from './ui-capabilities'

import type { Context } from 'hono'

function fakeHonoContext(): Context {
  return {
    req: {
      header: () => undefined,
    },
  } as unknown as Context
}

describe('clientCapabilities.uiCatalog and server advertisement', () => {
  test('normalizes uiCatalog and keeps undefined for legacy clients', () => {
    expect(normalizeClientUiCatalog(undefined)).toBeUndefined()
    expect(normalizeClientUiCatalog(null)).toBeUndefined()
    expect(normalizeClientUiCatalog([])).toEqual([])
    expect(normalizeClientUiCatalog(['sources@1', 'unknown@9', 'callout@1', 'sources@1'])).toEqual([
      'callout@1',
      'sources@1',
    ])
  })

  test('server capabilities advertise chatUiRender and catalog IDs', () => {
    expect(chatUiCapabilities()).toEqual({
      chatUiRender: true,
      chatUiCatalog: ['callout@1', 'info-card@1', 'data-table@1', 'sources@1'],
    })
  })

  test('queued messages preserve uiCatalog and omit it for legacy clients', () => {
    const queuedCtx = queuedChatContext(
      fakeHonoContext(),
      'pt-BR',
      {
        clientCapabilities: {
          localTools: true,
          secretCard: false,
          chartTypes: ['bar', 'pie'],
          uiCatalog: ['info-card@1', 'callout@1', 'future@9'],
        },
      },
      undefined,
    )

    expect(queuedCtx.uiCatalog).toEqual(['callout@1', 'info-card@1'])

    const admitted = queuedChatBody('sess-1', 'team-1', {
      streamId: 'stream-1',
      message: { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'oi' }] },
      locale: queuedCtx.locale,
      localTools: queuedCtx.localTools,
      chartTypes: queuedCtx.chartTypes,
      uiCatalog: queuedCtx.uiCatalog,
    })

    expect(admitted.clientCapabilities?.uiCatalog).toEqual(['callout@1', 'info-card@1'])

    const legacyCtx = queuedChatContext(
      fakeHonoContext(),
      'pt-BR',
      { clientCapabilities: { localTools: true } },
      undefined,
    )

    expect(legacyCtx.uiCatalog).toBeUndefined()

    const legacyAdmitted = queuedChatBody('sess-1', 'team-1', {
      streamId: 'stream-2',
      message: { id: 'm2', role: 'user', parts: [{ type: 'text', text: 'oi' }] },
      locale: legacyCtx.locale,
      localTools: legacyCtx.localTools,
    })

    expect(legacyAdmitted.clientCapabilities?.uiCatalog).toBeUndefined()
  })
})
