// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as Analytics from './analytics.ts'

const calls: string[] = []
let analytics: typeof Analytics

before(async () => {
  delete process.env.VITE_DEV_SERVER_URL
  // The key a build is given; without one nothing is built (see the last test).
  process.env.POSTHOG_KEY = 'test-project-key'
  mock.module('posthog-node', {
    namedExports: {
      PostHog: class {
        constructor() {
          calls.push('construct')
        }
        enable() {
          calls.push('enable')

          return Promise.resolve()
        }
        disable() {
          calls.push('disable')

          return Promise.resolve()
        }
        alias(payload: { distinctId: string; alias: string }) {
          calls.push(`alias:${payload.distinctId}:${payload.alias}`)
        }
        identify(payload: { distinctId: string }) {
          calls.push(`identify:${payload.distinctId}`)
        }
        capture(payload: { distinctId: string; event: string }) {
          calls.push(`capture:${payload.event}:${payload.distinctId}`)
        }
        captureException(_error: unknown, distinctId: string) {
          calls.push(`captureException:${distinctId}`)
        }
      },
    },
  })
  analytics = await import('./analytics.ts')
})

test('the setting never builds the client before the app is ready, and toggles it after', async () => {
  // watchCrashes applies the saved setting before app ready.
  analytics.setMainAnalyticsEnabled(true)
  assert.deepEqual(calls, [])

  await analytics.initMainAnalytics()
  assert.deepEqual(calls, ['construct'])

  analytics.setMainAnalyticsEnabled(false)
  analytics.setMainAnalyticsEnabled(true)
  assert.deepEqual(calls, ['construct', 'disable', 'enable'])
})

test('pre-ready setAnalyticsUser and captureMain queue and flush in order once initMainAnalytics resolves', async () => {
  process.env.POSTHOG_KEY = 'test-project-key'
  const fresh = (await import(
    `./analytics.ts?launch=${String(calls.length)}-pre-ready`
  )) as typeof Analytics
  const before = calls.length

  fresh.setMainAnalyticsEnabled(true)
  fresh.setAnalyticsUser('user-42', { email: 'u42@example.com' })
  fresh.captureMain('workspace_ready', { fast: true })
  assert.deepEqual(calls.slice(before), [])

  await fresh.initMainAnalytics()

  const recorded = calls.slice(before)

  assert.equal(recorded.length, 4)
  assert.equal(recorded[0], 'construct')
  assert.match(recorded[1], /^alias:user-42:[0-9a-f-]+$/)
  assert.notEqual(recorded[1], 'alias:user-42:user-42')
  assert.equal(recorded[2], 'identify:user-42')
  assert.equal(recorded[3], 'capture:workspace_ready:user-42')
})

test('a client that is off at launch is never built, so nothing can be sent', async () => {
  process.env.POSTHOG_KEY = 'test-project-key'
  // A module instance of its own, as at a launch.
  const fresh = (await import(`./analytics.ts?launch=${String(calls.length)}`)) as typeof Analytics
  const before = calls.length

  // What crash-reporter.ts passes for a self-hosted backend, or with the setting off.
  fresh.setMainAnalyticsEnabled(false)
  fresh.setAnalyticsUser('user-1', { email: 'someone@example.com' })
  fresh.captureMain('app_launched')
  await fresh.initMainAnalytics()
  fresh.setAnalyticsUser('user-1', { email: 'someone@example.com' })
  fresh.captureMain('app_launched')
  fresh.captureMainException(new Error('boom'))
  assert.equal(calls.length, before)
})

test('a launch that never applied the setting, such as a second instance, sends nothing', async () => {
  process.env.POSTHOG_KEY = 'test-project-key'
  // The second instance never calls watchCrashes, so nothing sets the setting.
  const fresh = (await import(
    `./analytics.ts?launch=${String(calls.length)}-second-instance`
  )) as typeof Analytics
  const before = calls.length

  fresh.setAnalyticsUser('user-3', { email: 'third@example.com' })
  fresh.captureMain('app_launched')
  await fresh.initMainAnalytics()
  fresh.captureMain('app_launched')
  fresh.captureMainException(new Error('boom'))
  assert.equal(calls.length, before)
})

test('a build given no project key never builds a client', async () => {
  delete process.env.POSTHOG_KEY
  const fresh = (await import(
    `./analytics.ts?launch=${String(calls.length)}-no-key`
  )) as typeof Analytics
  const before = calls.length

  fresh.setMainAnalyticsEnabled(true)
  fresh.setAnalyticsUser('user-2')
  fresh.captureMain('app_launched')
  await fresh.initMainAnalytics()
  fresh.captureMain('app_launched')
  assert.equal(calls.length, before)
})
