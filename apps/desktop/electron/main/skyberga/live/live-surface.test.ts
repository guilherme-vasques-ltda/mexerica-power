// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { surfacePause } from './live-surface.ts'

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
