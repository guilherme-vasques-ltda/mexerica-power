import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const frame = { url: 'app://./index.html' }
const event = { senderFrame: frame, sender: { mainFrame: frame } } as unknown as IpcMainInvokeEvent
const scope = { teamId: 'team', userId: 'owner' }
const turn = { sessionId: 'parent', turnId: 'turn' }
const start = { ...turn, kind: 'start', excerpt: 'á'.repeat(1024), consent: true } as const
const item = {
  ...turn,
  status: 'running',
  startedAt: '2026-12-10T18:00:00.000Z',
  reserved: 12,
  confirmed: 0,
}
const calls: unknown[] = []
let version: unknown = 1
let accepted = true
let listing: unknown = { items: [item, item], eligible: [turn] }

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../auth/ai-consent.ts', {
  namedExports: { readAIConsent: async () => ({ accepted }) },
})
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ userId: scope.userId, signal: new AbortController().signal }),
    callJson: async (method: string, path: string, body: unknown) => {
      if (path === '/agent/bots/capabilities')
        return {
          mexericaEngine: 1,
          mexericaEnginePlatforms: [process.platform],
          engineConsultation: version,
        }
      calls.push({ method, path, body })

      return method === 'GET' ? listing : { item }
    },
  },
})
const { consultationChannels } = await import('./consultations.ts')
const list = consultationChannels['agent:consultations']
const change = consultationChannels['agent:consultation']

test('one derived row per turn, only the chosen excerpt goes out, stop does not resend it', async () => {
  assert.deepEqual(await list(event, scope), { items: [item], eligible: [] })
  assert.deepEqual(await change(event, scope, start), item)
  assert.deepEqual(await change(event, scope, { ...turn, kind: 'stop' }), item)
  assert.deepEqual(calls.splice(0), [
    { method: 'GET', path: '/agent/bots/consultations?teamId=team&version=1', body: undefined },
    {
      method: 'POST',
      path: '/agent/bots/parent/consultation',
      body: {
        teamId: 'team',
        version: 1,
        turnId: 'turn',
        excerpt: start.excerpt,
        consent: true,
      },
    },
    {
      method: 'POST',
      path: '/agent/bots/parent/consultation/stop',
      body: {
        teamId: 'team',
        version: 1,
        turnId: 'turn',
      },
    },
  ])
})

test('no route for an old server, stale account, untrusted frame, invalid input or missing consent', async () => {
  for (version of [undefined, '1', 2]) {
    assert.equal(await list(event, scope), null)
    assert.equal(await change(event, scope, start), null)
  }
  version = 1
  assert.equal(await list({ ...event, senderFrame: null }, scope), null)
  assert.equal(await change(event, { ...scope, userId: 'other' }, start), null)
  for (const bad of [
    { excerpt: '' },
    { excerpt: ' a' },
    { excerpt: `${start.excerpt}a` },
    { consent: false },
    { sessionId: '..' },
    { kind: 'other' },
  ])
    assert.equal(await change(event, scope, { ...start, ...bad }), null)
  accepted = false
  assert.equal(await change(event, scope, start), null)
  assert.deepEqual(calls, [])
})

test('rejects unexpected fields, long or premature results and invalid balances', async () => {
  for (const bad of [
    { extra: true },
    { result: 'early' },
    { status: 'completed', result: 'á'.repeat(257) },
    { reserved: -1 },
  ]) {
    listing = { items: [{ ...item, ...bad }], eligible: [] }
    assert.equal(await list(event, scope), null)
  }
})
