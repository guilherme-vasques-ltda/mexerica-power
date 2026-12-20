// With the app's switch off (MEP-1305): no copy of any round, no question to the server and no
// channel for the screen, even when the server announces it names each round.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'

import { TURN_UNDO_ENABLED } from '../../../shared/mexerica/turn-undo.ts'

import type { SocketLike } from '../../main/local-runtime/tunnel-streams.ts'

const userData = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-undo-off-')))
const project = path.join(userData, 'project')
const asked = { server: 0, accounts: 0 }

mkdirSync(project)
mock.module('electron', {
  namedExports: { app: { getPath: () => userData }, shell: {}, BrowserWindow: {} },
})
mock.module('../../agent/http.ts', {
  namedExports: {
    callJson: async () => {
      asked.server += 1

      return { turnUndo: 1 }
    },
  },
})
mock.module('../../auth-session.ts', {
  namedExports: {
    authSession: {
      context: () => ({
        epoch: 1,
        api: 'https://api.example.test',
        token: 'token',
        userId: 'user-1',
        signal: new AbortController().signal,
      }),
      subscribe: () => {
        asked.accounts += 1

        return () => {}
      },
      settled: () => Promise.resolve(),
    },
  },
})
mock.module('../../main/local-runtime/sleep-prevention-electron.ts', {
  namedExports: { taskActivity: { refresh: async () => false } },
})

const { checkpointChannels } = await import('./channels.ts')
const { turnCheckpoints } = await import('./electron.ts')

test('with the switch off, no copy is kept and the screen has no channel to ask', async (t) => {
  t.after(() => rmSync(userData, { recursive: true, force: true }))
  const socket: SocketLike = { readyState: 1, send() {}, close() {}, addEventListener() {} }
  const connect = turnCheckpoints.wrap(() => socket)

  assert.equal(TURN_UNDO_ENABLED, false)
  assert.deepEqual(checkpointChannels, {})
  assert.equal(connect('transport', 'claude-code'), socket)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(connect('transport', 'claude-code'), socket)
  await turnCheckpoints.remember(project)
  assert.equal(existsSync(path.join(userData, 'mexerica')), false)
  assert.deepEqual(asked, { server: 0, accounts: 0 })
})
