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
      },
    },
  })
  analytics = await import('./analytics.ts')
})

test('the setting never builds the client before the app is ready, and toggles it after', () => {
  // watchCrashes applies the saved setting before app ready.
  analytics.setMainAnalyticsEnabled(true)
  assert.deepEqual(calls, [])

  analytics.initMainAnalytics()
  assert.deepEqual(calls, ['construct'])

  analytics.setMainAnalyticsEnabled(false)
  analytics.setMainAnalyticsEnabled(true)
  assert.deepEqual(calls, ['construct', 'disable', 'enable'])
})

test('a client that is off at launch is never built, so nothing can be sent', async () => {
  // A module instance of its own, as at a launch.
  const fresh = (await import(`./analytics.ts?launch=${String(calls.length)}`)) as typeof Analytics
  const before = calls.length

  // What crash-reporter.ts passes for a self-hosted backend, or with the setting off.
  fresh.setMainAnalyticsEnabled(false)
  fresh.initMainAnalytics()
  fresh.setAnalyticsUser('user-1', { email: 'someone@example.com' })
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
  fresh.initMainAnalytics()
  fresh.captureMain('app_launched')
  assert.equal(calls.length, before)
})
