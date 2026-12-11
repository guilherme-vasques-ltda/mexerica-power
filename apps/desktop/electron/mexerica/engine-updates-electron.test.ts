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
mock.module('../main/env.ts', { namedExports: { isDev: false } })
mock.module('../main/local-runtime/sleep-prevention-electron.ts', {
  namedExports: { taskActivity: { inTurn: () => Promise.resolve(false), busy: () => false } },
})

const { startEngineUpdates, stopEngineUpdates } = await import('./engine-updates-electron.ts')
const env = () => Promise.resolve({})

test('an app that is not installed never starts the engine updates', () => {
  state.isPackaged = false
  assert.equal(startEngineUpdates(env), false)
})

test('the installed app starts them once', () => {
  state.isPackaged = true
  assert.equal(startEngineUpdates(env), true)
  assert.equal(startEngineUpdates(env), false)
  stopEngineUpdates()
})
