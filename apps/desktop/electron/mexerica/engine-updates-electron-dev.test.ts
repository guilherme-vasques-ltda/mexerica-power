import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'

const state = { isPackaged: true }
const userData = mkdtempSync(path.join(os.tmpdir(), 'mexerica-engine-electron-'))

mock.module('electron', {
  namedExports: {
    app: {
      get isPackaged() {
        return state.isPackaged
      },
      getPath: () => userData,
    },
    BrowserWindow: { getAllWindows: () => [] },
  },
})
mock.module('../main/env.ts', { namedExports: { isDev: true } })
mock.module('../main/local-runtime/sleep-prevention-electron.ts', {
  namedExports: { taskActivity: { inTurn: () => Promise.resolve(false), busy: () => false } },
})

const { startEngineUpdates } = await import('./engine-updates-electron.ts')
const env = () => Promise.resolve({})

test('a development window never starts the engine updates, whatever backend it uses', () => {
  assert.equal(startEngineUpdates(env), false)
})
