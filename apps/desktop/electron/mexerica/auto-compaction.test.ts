import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  SummaryLimits,
  SummaryOffer,
} from '../../shared/mexerica/openai-background-summary.ts'
import type { IpcMainInvokeEvent } from 'electron'

test('background preparation preferences require an owner, a current local session and consent', async (t) => {
  const instanceId = 'engine-12345678-1234-1234-1234-123456789abc'
  const target = { instanceId, teamId: 'example', chatId: 'chat', model: 'gpt-6.2-sol' }
  const event = { sender: {} } as IpcMainInvokeEvent
  const limits = { prepareAt: 150_000, applyAt: 200_000 }
  const account = new AbortController()
  let chat: { isOwner?: boolean; runtimeId: string } = {
    runtimeId: `local_example_device_mexerica-engine_${instanceId}`,
  }
  let windowAllowed = false
  let live = true
  let confirmation: 'decline' | 'accept' | 'sign-out' = 'decline'
  let saved: SummaryLimits | null = null
  const writes = t.mock.fn((next: SummaryLimits | null) => {
    saved = next
  })
  const confirm = t.mock.fn(async () => {
    if (confirmation === 'sign-out') account.abort()

    return confirmation !== 'decline'
  })

  t.mock.module('./app-window.ts', { namedExports: { engineWindow: () => windowAllowed } })
  t.mock.module('../account-request.ts', {
    namedExports: { stillCurrent: () => account.signal.throwIfAborted() },
  })
  t.mock.module('../agent/conversations.ts', {
    namedExports: { getConversation: async () => chat },
  })
  t.mock.module('../agent/http.ts', {
    namedExports: { agentAccount: async () => ({ signal: account.signal }) },
  })
  t.mock.module('../atlas/client.ts', { namedExports: { call: async () => null } })
  t.mock.module('../consent.ts', { namedExports: { requireMainProcessConsent: confirm } })
  t.mock.module('../main/i18n.ts', {
    namedExports: { activeLocaleCode: () => 'en', t: (text: string) => text },
  })
  t.mock.module('../main/local-runtime/index.ts', {
    namedExports: {
      backgroundSummaryTarget: async () => live && { check: () => {} },
      embeddedEngine: {
        backgroundSummary: async (
          _instance: string,
          scope: { check: () => void },
          next?: SummaryLimits | null,
        ): Promise<SummaryOffer> => {
          scope.check()
          if (next !== undefined) writes(next)

          return { limits: saved, maxApplyAt: 350_000, phase: saved ? 'waiting' : 'off' }
        },
      },
    },
  })
  const { autoCompactionChannels } = await import('./auto-compaction.ts')
  const save = autoCompactionChannels['mexerica:saveBackgroundSummary']

  assert.equal(await save(event, target, limits), null)
  windowAllowed = true
  live = false
  assert.equal(await save(event, target, limits), null)
  live = true
  assert.equal(await save(event, target, limits), null)
  assert.equal(await save(event, target, null), null)
  chat = { ...chat, isOwner: true }
  assert.equal(await save(event, target, { ...limits, applyAt: 500_000 }), null)
  assert.equal(confirm.mock.callCount(), 0)
  assert.equal(writes.mock.callCount(), 0)

  assert.equal((await save(event, target, limits))?.phase, 'off')
  assert.equal(writes.mock.callCount(), 0)
  confirmation = 'accept'
  assert.deepEqual((await save(event, target, limits))?.limits, limits)
  assert.equal(confirm.mock.callCount(), 2)
  assert.equal((await save(event, target, null))?.phase, 'off')
  assert.equal(confirm.mock.callCount(), 2)
  assert.equal(writes.mock.callCount(), 2)

  confirmation = 'sign-out'
  await assert.rejects(async () => save(event, target, limits), { name: 'AbortError' })
  assert.equal(writes.mock.callCount(), 2)
})
