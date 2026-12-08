import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import { nativeKeyOf } from './composio/catalog-dedupe.ts'
import {
  NATIVE_NOT_READY_DEFAULT,
  isNotConfiguredCode,
  nativeNotReady,
  noteNativeNotReady,
  noteNativeProbe,
  resetNativeReadiness,
} from './native-readiness.ts'

const store = new Map<string, string>()

Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  },
})

beforeEach(() => {
  store.clear()
  resetNativeReadiness()
})

const learned = () =>
  Object.keys(JSON.parse(store.get('mexerica.native-not-ready') ?? '{}') as object)

test('GitHub starts hidden, and the catalog service takes its place', () => {
  assert.deepEqual(NATIVE_NOT_READY_DEFAULT, ['github'])
  assert.equal(nativeKeyOf('github'), 'github')
  assert.equal(nativeKeyOf('github', new Set(['github'])), null)
  assert.equal(nativeKeyOf('slack', new Set(['github'])), 'slack')
})

test('a server that answers not configured hides that service for an hour', () => {
  noteNativeNotReady('discord_not_configured', 1_000)
  noteNativeNotReady('linear_oauth_not_configured', 1_000)
  assert.deepEqual(learned().sort(), ['discord', 'linear'])
})

test('what was learned is forgotten after an hour, so a prepared server shows the card again', () => {
  noteNativeNotReady('discord_not_configured', Date.now() - 2 * 60 * 60 * 1000)
  resetNativeReadiness()
  assert.deepEqual([...nativeNotReady()], ['github'])
  noteNativeNotReady('discord_not_configured')
  resetNativeReadiness()
  assert.deepEqual([...nativeNotReady()].sort(), ['discord', 'github'])
})

test('other errors, and codes of services with no card, hide nothing', () => {
  noteNativeNotReady('forbidden')
  noteNativeNotReady('email_not_configured')
  noteNativeNotReady(undefined)
  assert.deepEqual(learned(), [])
})

test('the code check covers every not configured answer', () => {
  assert.equal(isNotConfiguredCode('github_app_not_configured'), true)
  assert.equal(isNotConfiguredCode('forbidden'), false)
  assert.equal(isNotConfiguredCode(undefined), false)
})

test('a readiness check overrides the starting list: ready brings the card back, not ready hides it', () => {
  noteNativeProbe('github', true)
  assert.equal(nativeNotReady().has('github'), false)
  noteNativeProbe('github', false)
  assert.equal(nativeNotReady().has('github'), true)
  noteNativeProbe('discord', false)
  assert.equal(nativeNotReady().has('discord'), true)
})

test('a learned hide lapses inside the same session, and a ready check wins over it', () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  noteNativeNotReady('discord_not_configured')
  assert.equal(nativeNotReady().has('discord'), true)
  mock.timers.tick(61 * 60 * 1000)
  assert.equal(nativeNotReady().has('discord'), false)
  noteNativeNotReady('linear_oauth_not_configured')
  noteNativeProbe('linear', true)
  assert.equal(nativeNotReady().has('linear'), false)
  mock.timers.reset()
})
