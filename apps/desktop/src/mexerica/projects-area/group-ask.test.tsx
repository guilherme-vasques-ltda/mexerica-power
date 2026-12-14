import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

// The way from a group's "What do you want to do?" field to the server, past the app's own
// bridge: the group picked here must reach the request that creates the task.
mock.module('../../../electron/main/device-identity.ts', () => ({
  readDeviceIdentity: () => ({ deviceId: 'device' }),
}))

const { nextTaskGroupId, nextTaskProjectId, startNextTaskIn, takeNextTaskWorkspace } =
  await import('../../lib/taskProjects')
const { postChatAttempt } = await import('../../../electron/agent/chat-attempt')

const P = '11111111-1111-4111-8111-111111111111'
const G = '44444444-4444-4444-8444-444444444444'

test('a task asked from a group carries its project and group to the server', async () => {
  startNextTaskIn('team', '/home/me/Mexerica/mexerica', 'Mexerica', P, G)
  const mexericaProjectId = nextTaskProjectId('team')
  const mexericaProjectGroupId = nextTaskGroupId('team')

  takeNextTaskWorkspace('team', { kind: 'local' })
  assert.equal(nextTaskGroupId('team'), undefined)
  const bodies: Record<string, unknown>[] = []
  const realFetch = globalThis.fetch

  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string) as Record<string, unknown>)

    return new Response('', { status: 200 })
  }) as unknown as typeof fetch
  try {
    await postChatAttempt(
      {
        streamId: 's',
        sessionId: 'session',
        teamId: 'team',
        explicitResume: false,
        state: {
          firstByteTimeouts: 0,
          resumeFrom: 0,
          reconnectAttempts: 0,
          idleTimeouts: 0,
          freshRetryAttempts: 0,
          continuationAccepted: false,
        },
        signal: new AbortController().signal,
        emit: () => {},
      } as never,
      { messages: [], mexericaProjectId, mexericaProjectGroupId } as never,
      { api: 'https://api.invalid', token: 't' } as never,
      new AbortController(),
      false,
    )
  } finally {
    globalThis.fetch = realFetch
  }

  assert.equal(bodies[0]?.mexericaProjectId, P)
  assert.equal(bodies[0]?.mexericaProjectGroupId, G)
})
