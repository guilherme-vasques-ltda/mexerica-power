import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown; timeoutMs?: number }[] = []

mock.module('../agent/http.ts', {
  namedExports: {
    callJson: async (method: string, route: string, body?: unknown, timeoutMs?: number) => {
      calls.push({ method, route, body, timeoutMs })

      return { visits: [], revision: 1 }
    },
    teamQuery: (teamId?: string) => (teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''),
  },
})

const {
  SESSION_RECENTS_TIMEOUT_MS,
  forgetSessionRecents,
  importSessionRecents,
  listSessionRecents,
  recordSessionRecent,
} = await import('./session-recents.ts')

beforeEach(() => {
  calls.length = 0
})

test('session recents IPC bridge maps routes and applies bounded timeouts', async () => {
  await listSessionRecents('team-1')
  await recordSessionRecent('team-1', 'sess-1', 1234)
  await importSessionRecents('team-1', [{ sessionId: 'sess-1', openedAt: 1234 }])
  await forgetSessionRecents('team-1', ['sess/1'])
  await forgetSessionRecents('team-1', ['a', 'b', 'a'])
  await forgetSessionRecents('team-1', [])

  assert.deepEqual(calls, [
    {
      method: 'GET',
      route: '/agent/session-recents?teamId=team-1',
      body: undefined,
      timeoutMs: SESSION_RECENTS_TIMEOUT_MS,
    },
    {
      method: 'POST',
      route: '/agent/session-recents',
      body: { teamId: 'team-1', sessionId: 'sess-1', openedAt: 1234 },
      timeoutMs: SESSION_RECENTS_TIMEOUT_MS,
    },
    {
      method: 'POST',
      route: '/agent/session-recents/import',
      body: { teamId: 'team-1', visits: [{ sessionId: 'sess-1', openedAt: 1234 }] },
      timeoutMs: SESSION_RECENTS_TIMEOUT_MS,
    },
    {
      method: 'DELETE',
      route: '/agent/session-recents/sess%2F1?teamId=team-1',
      body: undefined,
      timeoutMs: SESSION_RECENTS_TIMEOUT_MS,
    },
    {
      method: 'DELETE',
      route: '/agent/session-recents?teamId=team-1&sessionId=a&sessionId=b',
      body: undefined,
      timeoutMs: SESSION_RECENTS_TIMEOUT_MS,
    },
  ])
})
