// The shared table of cases (packages/redaction/src/cases.ts), run against the main process's
// PostHog exception path: the error, its stack and cause, and the properties beside it.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import { REDACTION_CASES, caseProblems } from '../../../../packages/redaction/src/cases.ts'

import type * as Analytics from '../analytics.ts'

const sent: { error: Error; properties: Record<string, unknown> }[] = []
const events: { event: string; properties?: Record<string, unknown> }[] = []
let analytics: typeof Analytics

before(async () => {
  delete process.env.VITE_DEV_SERVER_URL
  process.env.POSTHOG_KEY = 'test-project-key'
  mock.module('posthog-node', {
    namedExports: {
      PostHog: class {
        enable() {
          return Promise.resolve()
        }
        captureException(error: Error, _distinctId: string, properties: Record<string, unknown>) {
          sent.push({ error, properties })
        }
        capture(message: { event: string; properties?: Record<string, unknown> }) {
          events.push(message)
        }
      },
    },
  })
  analytics = await import('../analytics.ts')
  analytics.setMainAnalyticsEnabled(true)
  await analytics.initMainAnalytics()
})

for (const c of REDACTION_CASES) {
  test(`${c.name} never reaches PostHog from the main process`, () => {
    const error = new Error(c.input, { cause: new Error(c.input) })

    error.stack = `Error: ${c.input}\n    at main (index.js:1:1)`
    sent.length = 0
    analytics.captureMainException(error, { detail: c.input, nested: { list: [c.input] } })

    assert.equal(sent.length, 1)
    const [{ error: out, properties }] = sent
    const nested = properties.nested as { list: string[] }

    assert.ok(out instanceof Error)
    for (const text of [
      out.message,
      out.stack ?? '',
      (out.cause as Error).message,
      String(properties.detail),
      nested.list[0],
    ]) {
      assert.deepEqual(caseProblems(c, text), [])
    }
    assert.ok(error.message === c.input, 'the caller keeps its own error')
  })
}

for (const c of REDACTION_CASES) {
  test(`${c.name} never reaches PostHog in a main-process event's details`, () => {
    events.length = 0
    analytics.captureMain('main_op', { ok: false, error: c.input, nested: { list: [c.input] } })

    assert.equal(events.length, 1)
    const properties = events[0].properties ?? {}
    const nested = properties.nested as { list: string[] }

    for (const text of [String(properties.error), nested.list[0]]) {
      assert.deepEqual(caseProblems(c, text), [])
    }
    assert.equal(properties.ok, false)
  })
}
