import assert from 'node:assert/strict'
import { test } from 'node:test'

import { executable, verdict } from './abrir-app.mjs'

test('a bundle opens through its executable', () => {
  assert.equal(executable('/x/Mexerica.app'), '/x/Mexerica.app/Contents/MacOS/Mexerica')
  assert.equal(executable('/x/electron'), '/x/electron')
})

test('an app that stays up and takes its lock passes', () => {
  assert.equal(verdict({ output: '[info] ready\n', exit: null, locked: true }), null)
})

test('an app that stays up silently but never takes its lock fails, as macOS shows the error only in a dialog', () => {
  assert.match(
    verdict({ output: '', exit: null, locked: false }),
    /never took its single-instance lock/u,
  )
})

test('a main-process error fails even while the error dialog keeps the app open', () => {
  const output =
    'A JavaScript error occurred in the main process\nApp threw an error during load\nError: Calling `require` for "electron"'

  assert.match(verdict({ output, exit: null, locked: false }), /main process error/u)
})

test('an app that quits while starting fails', () => {
  assert.match(verdict({ output: '', exit: 1, locked: false }), /quit while starting \(exit 1\)/u)
})
