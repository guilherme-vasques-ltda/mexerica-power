// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sightPause, surfacePause } from './live-surface.ts'

const surface = (windowId: number, appPid: number) => ({
  windowId,
  appPid,
  identity: 'w' + String(windowId),
  bundleId: 'com.example.app' + String(appPid),
  appName: 'App ' + String(appPid),
})

test('Live goes on when the person moves to another ordinary window or app', () => {
  assert.equal(surfacePause({ kind: 'allowed', surface: surface(1, 10) }, true), null)
  assert.equal(surfacePause({ kind: 'allowed', surface: surface(2, 20) }, true), null)
  assert.equal(surfacePause({ kind: 'allowed', surface: surface(1, 10) }, true), null)
})

test('a protected app in front pauses Live, and so does a busy person', () => {
  assert.equal(surfacePause({ kind: 'policy_denied', status: 403 }, true), 'protected_app')
  assert.equal(surfacePause({ kind: 'busy_human', status: 409 }, true), 'user_interrupted')
})

test('between windows, or with no window Live may see in front, Live holds on instead of pausing', () => {
  // A window that is not focused yet, the panel itself or no window at all: the picture waits.
  assert.equal(surfacePause({ kind: 'policy_denied', status: 403 }, false), null)
  assert.equal(surfacePause({ kind: 'comm_error' }, true), null)
  assert.equal(surfacePause({ kind: 'comm_error' }, false), null)
})

test('Live waits only when the window is what is missing, never for a lost gate', () => {
  const off = { kind: 'comm_error' } as const
  const held = { kind: 'policy_denied', status: 403 } as const

  // A lost connection or an unfinished input cleanup: no window to wait for.
  assert.equal(
    sightPause({ access: off, focused: false, blocked: true, screenMissing: false }),
    'window_lost',
  )
  // A held capture with a window in front still says protected.
  assert.equal(
    sightPause({ access: held, focused: true, blocked: true, screenMissing: false }),
    'protected_app',
  )
  assert.equal(
    sightPause({ access: held, focused: false, blocked: true, screenMissing: false }),
    'window_lost',
  )
  // Gate ready: no window in front holds, and the Screen Recording "no" has its own pause.
  assert.equal(
    sightPause({ access: off, focused: false, blocked: false, screenMissing: false }),
    null,
  )
  assert.equal(
    sightPause({ access: off, focused: false, blocked: false, screenMissing: true }),
    'screen_permission',
  )
})
