// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAC_SETTINGS, readSetting, setMacSetting } from './mac-settings.ts'
import { matchesProtectedApp, systemApps } from './surface-policy.ts'
import { readWorkSteps } from './work-step.ts'

const step = (setting: string, value: string) => readSetting({ action: 'setting', setting, value })!

test('each setting is done only once it is read back', async () => {
  for (const [setting, value, shown] of [
    ['dark_mode', 'on', 'true'],
    ['dock_hidden', 'off', 'false'],
    ['dock_position', 'left', 'left'],
    ['volume', '30', '31'],
    ['muted', 'on', 'true'],
  ] as const) {
    const ran: string[] = []
    const answers = (now: string) => async (script: string) => {
      ran.push(script)

      return ran.length % 2 ? '' : now
    }

    assert.equal(await setMacSetting(step(setting, value), answers(shown), 'darwin'), 'done')
    assert.equal(ran.length, 2, 'written once and read once')
    const other = setting === 'volume' ? '80' : 'other'

    assert.equal(await setMacSetting(step(setting, value), answers(other), 'darwin'), 'unconfirmed')
  }
})

test('a Mac that refuses or waits for the person is never a success', async () => {
  const fails = (error: object) => () => Promise.reject(Object.assign(new Error('no'), error))
  const dark = step('dark_mode', 'on')
  const denied = { stderr: 'Not authorized to send Apple events to System Events. (-1743)' }

  assert.equal(await setMacSetting(dark, fails(denied), 'darwin'), 'protected_app')
  assert.equal(await setMacSetting(dark, fails({ killed: true }), 'darwin'), 'unconfirmed')
  assert.equal(await setMacSetting(dark, fails({}), 'darwin'), 'failed')
  const silent = async () => 'missing value'

  assert.equal(await setMacSetting(step('volume', '30'), silent, 'darwin'), 'not_found')
  assert.equal(await setMacSetting(dark, silent, 'win32'), 'not_found')
})

test('only what is on the list, with a value that fits, is read', () => {
  for (const [setting, value] of [
    ['dark_mode', 'true'],
    ['volume', '101'],
    ['volume', '5" & (do shell script "id") & "'],
    ['dock_position', 'top'],
    ['password', 'on'],
    ['toString', 'on'],
  ])
    assert.equal(readSetting({ action: 'setting', setting, value }), null, `${setting} ${value}`)
  assert.equal(readSetting({ action: 'setting', setting: 'muted', value: 'on', to: 'x' }), null)
  assert.equal(
    readWorkSteps([{ action: 'setting', setting: 'muted', value: 'on' }])?.[0]?.ends,
    null,
  )
  assert.equal(MAC_SETTINGS.length, 5)
})

test('System Settings itself stays out of reach', () => {
  const settings = { bundleId: 'com.apple.systempreferences', appName: 'System Settings' }

  assert.ok(matchesProtectedApp(systemApps, settings as never))
})
