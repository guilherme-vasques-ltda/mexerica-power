// Without a project key, or with diagnostics turned off before the client starts, the main
// process never creates a PostHog client, so no error detail can leave.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type * as Analytics from '../analytics.ts'

const created: unknown[] = []

/** A fresh copy of the module, so each test reads the project key anew. */
const freshAnalytics = (tag: string): Promise<typeof Analytics> =>
  import(`../analytics.ts?${tag}`) as Promise<typeof Analytics>

mock.module('posthog-node', {
  namedExports: {
    PostHog: class {
      constructor() {
        created.push(this)
      }
      enable() {
        return Promise.resolve()
      }
      capture() {}
      captureException() {}
    },
  },
})

test('without a project key nothing is created or sent', async () => {
  delete process.env.POSTHOG_KEY
  const analytics = await freshAnalytics('no-key')

  analytics.setMainAnalyticsEnabled(true)
  await analytics.initMainAnalytics()
  analytics.captureMainException(new Error('failed for maria@exemplo.com'))
  analytics.captureMain('main_op', { error: 'failed for maria@exemplo.com' })

  assert.equal(created.length, 0)
})

test('with diagnostics turned off nothing is created or sent', async () => {
  process.env.POSTHOG_KEY = 'test-project-key'
  const analytics = await freshAnalytics('off')

  analytics.setMainAnalyticsEnabled(false)
  await analytics.initMainAnalytics()
  analytics.captureMainException(new Error('failed for maria@exemplo.com'))
  analytics.captureMain('main_op', { error: 'failed for maria@exemplo.com' })

  assert.equal(created.length, 0)
})

test('the same capture does create the client once diagnostics are on', async () => {
  process.env.POSTHOG_KEY = 'test-project-key'
  const analytics = await freshAnalytics('on')

  analytics.setMainAnalyticsEnabled(true)
  await analytics.initMainAnalytics()

  assert.equal(created.length, 1)
})
