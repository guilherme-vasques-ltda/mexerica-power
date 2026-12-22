import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { stepReason } from './labels'
import { parseTower } from './parse-tower'
import { UntilDetails } from './UntilDetails'

const until = {
  pullRequest: 'https://github.com/acme/site/pull/12',
  maxAttempts: 3,
  maxMinutes: 60,
  maxCostUsd: 5,
  attempt: 2,
  phase: 'verifying',
  deadlineAt: '2026-12-22T13:00:00Z',
  costUsd: 1.25,
  attempts: [
    {
      startedAt: '2026-12-22T12:00:00Z',
      summary: 'All <b>good</b>.',
      costUsd: 0.5,
      check: { state: 'failed', sha: 'a1', failed: ['unit tests'], at: '2026-12-22T12:10:00Z' },
    },
    { startedAt: '2026-12-22T12:12:00Z' },
  ],
}

const stepWith = (extra: Record<string, unknown>) => {
  const page = parseTower({
    items: [],
    requests: [
      {
        id: 'r',
        steps: [{ botId: 'b', title: 'Fix', status: 'blocked', reason: 'raw', ...extra }],
      },
    ],
  })

  return page.requests[0]!.steps[0]!
}
const html = (value: NonNullable<ReturnType<typeof stepWith>['until']>) =>
  renderToStaticMarkup(createElement(UntilDetails, { until: value }))

test('a step from an older server, or with a condition this app cannot read, shows as before', () => {
  for (const value of [
    undefined,
    'x',
    { ...until, pullRequest: 'https://evil.test/acme/site/pull/12' },
    { ...until, maxAttempts: '3' },
  ]) {
    const step = stepWith({ until: value })

    assert.equal(step.until, undefined)
    assert.equal(stepReason(step), 'raw')
  }
})

test('the condition, the limits and each attempt are shown as plain text', () => {
  const shown = html(stepWith({ until }).until!)

  assert.match(shown, /href="https:\/\/github\.com\/acme\/site\/pull\/12"/)
  assert.match(shown, /acme\/site#12/)
  assert.match(shown, /Attempt 2 of 3 · ≈ \$1\.25 of \$5\.00 · Until/)
  assert.match(shown, /Reading the checks on GitHub/)
  assert.match(shown, /Checks failed: unit tests/)
  assert.match(shown, /All &lt;b&gt;good/)
  assert.doesNotMatch(shown, /stop was not confirmed/)
})

test('each ending has its own words, and one this app does not know keeps the server text', () => {
  const words = [
    'met',
    'attempts',
    'time',
    'cost',
    'cost_unknown',
    'unreadable',
    'cancelled',
    'gave_up',
  ].map((end) => stepReason(stepWith({ until: { ...until, end } })))

  assert.equal(new Set(words).size, 8)
  assert.ok(!words.includes('raw'))
  assert.equal(stepReason(stepWith({ until: { ...until, end: 'later' } })), 'raw')
  assert.match(
    html(stepWith({ until: { ...until, end: 'time', stopUnconfirmed: true } }).until!),
    /The stop was not confirmed/,
  )
})
