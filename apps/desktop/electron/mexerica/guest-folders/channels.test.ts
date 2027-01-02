import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const sent: { method: string; route: string; body: unknown }[] = []
const record = { id: '765985bd-f2fa-4a47-be79-21bedad5de01', sessionId: 'session', state: 'ready' }
let digest = 'seen'
let fails = false
let current: Record<string, unknown> = record

mock.module('../../agent/http.ts', {
  namedExports: {
    callJson: (method: string, route: string, body: unknown) => {
      sent.push({ method, route, body })

      return Promise.resolve({ hiddenPaths: ['notes.txt'] })
    },
  },
})
mock.module('../../main/project-workspace-ipc.ts', {
  namedExports: {
    handler: (_name: string, run: (context: unknown, input: unknown) => unknown) => run,
  },
})
mock.module('./view.ts', {
  namedExports: {
    guestView: () =>
      fails
        ? Promise.reject(new Error('git failed'))
        : Promise.resolve({ state: 'ready', files: [], hidden: 0, omittedFiles: 0, digest }),
  },
})

const { guestFolderCopyChannels } = await import('./channels.ts')
const context = {
  store: { get: () => current, checked: () => Promise.resolve() },
  teamId: 'team',
  guard: () => {},
}
const publish = (seen: string) =>
  (
    guestFolderCopyChannels['project-workspaces:guest-publish'] as unknown as (
      ctx: unknown,
      input: unknown,
    ) => Promise<unknown>
  )(context, { id: record.id, digest: seen })

test('only the previewed version of a conversation copy is sent', async () => {
  assert.deepEqual(await publish('stale'), { state: 'changed' })
  fails = true
  await assert.rejects(publish('seen'), /git failed/)
  fails = false
  for (const other of [{ sessionId: null }, { forPlan: true }, { setId: 'set' }]) {
    current = { ...record, ...other }
    await assert.rejects(publish('seen'), /cannot be shared/)
  }
  assert.equal(sent.length, 0)

  current = record
  digest = 'new'
  assert.deepEqual(await publish('new'), { state: 'published', hiddenPaths: ['notes.txt'] })
  assert.deepEqual(sent, [
    {
      method: 'PUT',
      route: '/teams/team/mexerica-guest-folders/session/version',
      body: { files: [] },
    },
  ])
})
