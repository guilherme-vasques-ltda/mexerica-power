// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { CenterCommand } from './contract.ts'

const calls: unknown[][] = []

mock.module('../../../electron/agent/http.ts', {
  exports: {
    callJson: async (...args: unknown[]) => {
      calls.push(args)
    },
  },
})
const { memoryCenterChannels } = await import('../../../electron/mexerica/memory-center.ts')
const request = (cmd: CenterCommand, team = 'a/b') =>
  memoryCenterChannels['mexerica:memoryCenter'](null, team, cmd)

test('only allowlisted routes and bodies reach authenticated HTTP', async () => {
  calls.length = 0
  const change = { ignoreSource: { id: 's', enabled: true }, userId: 'other', teamId: 'other' }
  const input = { kind: 'decision' as const, text: ' private text ', authorId: 'other' }
  const record = { id: 'm/?', scope: 'team' as const }
  const entry = { sessionId: 's/?', id: 'n#', version: 4 }

  await request({ op: 'settings' })
  await request({ op: 'configure', revision: 0, change })
  await request({ op: 'reviews' })
  await request({ op: 'decide', id: 'r/1', revision: 8, action: 'dismiss' })
  await request({ op: 'history', ...record })
  await request({ op: 'reviewConsultation', id: record.id, revision: 4, sessionId: 's/?' })
  await request({
    op: 'manage',
    ...record,
    revision: 6,
    change: { action: 'correct', text: 'new' },
  })
  await request({
    op: 'batch',
    items: [{ id: 'm', revision: 6, teamId: 'other' }],
    action: 'verify',
    validUntil: '2099-01-01',
  } as CenterCommand)
  await request({
    op: 'batch',
    items: [{ id: 'm', revision: 6 }],
    action: 'validity',
    validUntil: null,
  })
  await request({ op: 'targets' })
  await request({
    op: 'entries',
    sessionId: entry.sessionId,
    state: 'active',
    query: 'a&state=expired',
  })
  await request({ op: 'add', sessionId: entry.sessionId, input })
  await request({ op: 'edit', ...entry, input })
  const audience = 'f'.repeat(64)
  const share = { op: 'share' as const, ...entry, audience, readers: ['other'], text: 'new text' }

  await request(share)
  await request({ op: 'remove', ...entry, purge: false })
  await request({ op: 'remove', ...entry, purge: true })
  const notebook = '/agent/notebooks/a%2Fb/s%2F%3F'
  const body = { kind: 'decision', text: 'private text', expiresAt: null }

  assert.deepEqual(calls, [
    ['GET', '/agent/memory-settings?teamId=a%2Fb'],
    [
      'PUT',
      '/agent/memory-settings?teamId=a%2Fb',
      { revision: 0, ignoreSource: { id: 's', enabled: true } },
    ],
    ['GET', '/agent/memory-reviews?teamId=a%2Fb'],
    ['POST', '/agent/memory-reviews/r%2F1?teamId=a%2Fb', { revision: 8, action: 'dismiss' }],
    ['GET', '/agent/memories/m%2F%3F/history?teamId=a%2Fb&scope=team'],
    [
      'POST',
      '/agent/memories/m%2F%3F/history/review?teamId=a%2Fb&scope=personal',
      { revision: 4, sessionId: 's/?' },
    ],
    [
      'POST',
      '/agent/memories/m%2F%3F/manage?teamId=a%2Fb&scope=team',
      { revision: 6, action: 'correct', text: 'new' },
    ],
    [
      'POST',
      '/agent/memories/batch?teamId=a%2Fb&scope=personal',
      { items: [{ id: 'm', revision: 6 }], action: 'verify' },
    ],
    [
      'POST',
      '/agent/memories/batch?teamId=a%2Fb&scope=personal',
      { items: [{ id: 'm', revision: 6 }], action: 'validity', validUntil: null },
    ],
    ['GET', '/agent/notebooks/a%2Fb'],
    ['GET', `${notebook}?state=active&query=a%26state%3Dexpired`],
    ['POST', notebook, body],
    ['PATCH', `${notebook}/n%23`, { ...body, version: 4 }],
    ['PATCH', `${notebook}/n%23`, { action: 'share', version: 4, audience }],
    ['DELETE', `${notebook}/n%23?version=4`],
    ['DELETE', `${notebook}/n%23?version=4&purge=true`],
  ])
})

test('unknown operations, ambiguous segments, unsafe deletes and invalid revisions never reach HTTP', async () => {
  calls.length = 0
  for (const cmd of [
    { op: 'other', path: '/admin' },
    { op: 'entries', sessionId: '..', state: 'active' },
    { op: 'entries', sessionId: 's', state: 'private' },
    { op: 'entries', sessionId: 's', state: 'active', query: 'a'.repeat(257) },
    { op: 'decide', id: 'r', revision: -1, action: 'accept' },
    { op: 'manage', scope: 'personal', id: 'm', revision: 1, change: { action: 'publish' } },
    {
      op: 'manage',
      scope: 'team&teamId=other',
      id: 'm',
      revision: 1,
      change: { action: 'forget' },
    },
    { op: 'batch', items: [], action: 'verify' },
    { op: 'batch', items: [{ id: '..', revision: 1 }], action: 'verify' },
    { op: 'batch', items: [{ id: 'm', revision: -1 }], action: 'remove' },
    { op: 'batch', items: [{ id: 'm', revision: 1 }], action: 'forget' },
    { op: 'batch', items: Array(51).fill({ id: 'm', revision: 1 }), action: 'remove' },
    { op: 'configure', revision: 1, change: { paused: 'false' } },
    { op: 'configure', revision: 1, change: { captureEnabled: 1 } },
    { op: 'configure', revision: 1, change: { dreamingEnabled: true } },
    { op: 'configure', revision: 1, change: { dreamingEnabled: 'true' } },
    { op: 'configure', revision: 1, change: { memoryModel: { routeId: 'a/b', effort: 'low' } } },
    { op: 'configure', revision: 1, change: { memoryModel: { routeId: 'a', effort: 'max' } } },
    { op: 'configure', revision: 1, change: { memoryModel: 'a' } },
    { op: 'configure', revision: 1, change: { memoryModel: { runtimeId: '', model: 'a' } } },
    { op: 'configure', revision: 1, change: { memoryModel: { runtimeId: 'a' } } },
    { op: 'share', sessionId: 's', id: 'n', version: 1, audience: 'fake' },
    { op: 'share', sessionId: 's', id: 'n', version: 0, audience: 'a'.repeat(64) },
    { op: 'remove', sessionId: 's', id: 'n', version: 1, purge: 'false' },
    { op: 'remove', sessionId: 's', id: 'n', version: 0, purge: true },
  ])
    await assert.rejects(request(cmd as CenterCommand), TypeError)
  await assert.rejects(request({ op: 'targets' }, '.'), TypeError)
  assert.deepEqual(calls, [])
})

test('taking a post home sends only its three ids, and rejects ambiguous ones', async () => {
  calls.length = 0
  const take = { sourceChannelId: 'c/1', messageId: 'm?', targetBotSessionId: 'b' }

  await request({ op: 'takeHome', ...take, kind: 'decision', text: 'other' } as CenterCommand)
  for (const bad of [
    { ...take, messageId: '..' },
    { ...take, targetBotSessionId: ' ' },
  ])
    await assert.rejects(request({ op: 'takeHome', ...bad }), TypeError)
  assert.deepEqual(calls, [['POST', '/agent/notebooks/a%2Fb/take-home', take]])
})

test('the memory model sends only its route and effort, or null for local', async () => {
  calls.length = 0
  const memoryModel = { routeId: 'memoria', effort: 'low', key: 'other' } as const

  await request({ op: 'configure', revision: 1, change: { memoryModel } })
  await request({ op: 'configure', revision: 2, change: { memoryModel: null } })
  await request({ op: 'configure', revision: 3, change: { memoryModel: 'auto' } })
  await request({
    op: 'configure',
    revision: 4,
    change: { memoryModel: { runtimeId: 'mine', model: 'gpt-6-luna' } },
  })
  assert.deepEqual(
    calls.map((call) => call[2]),
    [
      { revision: 1, memoryModel: { routeId: 'memoria', effort: 'low' } },
      { revision: 2, memoryModel: null },
      { revision: 3, memoryModel: 'auto' },
      { revision: 4, memoryModel: { runtimeId: 'mine', model: 'gpt-6-luna' } },
    ],
  )
})

test('only enabling Dreaming sends a time zone', async () => {
  calls.length = 0
  const dreamingTimeZone = 'America/Sao_Paulo'

  await request({
    op: 'configure',
    revision: 1,
    change: { captureEnabled: true, dreamingTimeZone },
  })
  await request({
    op: 'configure',
    revision: 2,
    change: { dreamingEnabled: true, dreamingTimeZone },
  })
  await request({ op: 'configure', revision: 3, change: { dreamingEnabled: false } })
  assert.deepEqual(
    calls.map((call) => call[2]),
    [
      { revision: 1, captureEnabled: true },
      { revision: 2, dreamingEnabled: true, dreamingTimeZone },
      { revision: 3, dreamingEnabled: false },
    ],
  )
})
