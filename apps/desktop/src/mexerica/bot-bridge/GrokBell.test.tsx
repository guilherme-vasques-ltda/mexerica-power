import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { GrokBell } from './GrokBell'

import type { BellTestView } from '../../../shared/mexerica/bot-bridge-receipts'

const show = (
  testStatus?: BellTestView['status'],
  failed?: 'rejected' | 'unreachable',
  testOnlyFailure?: true,
  noticeTest?: boolean,
) =>
  renderToStaticMarkup(
    <GrokBell
      bell={{
        configured: true,
        on: true,
        host: 'grok.com',
        state: 'rung',
        failed,
        testOnlyFailure,
        notifiedAt: '2026-12-20T11:08:00.000Z',
        ...(testStatus && {
          test: { status: testStatus, scheduledAt: '2026-12-20T11:09:00.000Z' },
        }),
      }}
      ready
      noticeTest={noticeTest}
      missed={false}
      teamId={'a'.repeat(24)}
      id="11111111-1111-4111-8111-111111111111"
      refresh={() => Promise.resolve()}
    />,
  )

test('the scheduled notice test shows no delivery or answer', () => {
  expect(show('scheduled')).toContain('Test scheduled')
  expect(show('scheduled')).not.toContain('Notice accepted')
  expect(show('scheduled')).not.toContain('The answer comes back')
  expect(show()).not.toContain('Notice accepted')
})

test('a failed test is shown once and does not promise another attempt', () => {
  const rejected = show('rejected', 'rejected', true)
  const offline = show('unreachable', 'unreachable', true)

  expect(rejected).toContain('Grok rejected the test notice')
  expect(rejected).not.toContain('Grok refused the last notice')
  expect(offline).toContain('Could not reach Grok for the test')
  expect(offline).not.toContain('Could not notify Grok')
  expect(offline).not.toContain('Mexerica tries again.')
})

test('a failed real notice appears even if the previous test failed the same way', () => {
  const rejected = show('rejected', 'rejected')

  expect(rejected).toContain('Grok rejected the test notice')
  expect(rejected).toContain('Grok refused the last notice')
})

test('only a confirmed test outcome describes an accepted notice', () => {
  expect(show('accepted')).toContain('Notice accepted')
  expect(show('rejected')).toContain('Grok rejected the test notice')
  expect(show('unreachable')).toContain('Could not reach Grok for the test')
})

test('the notice alone is not offered for a test where the sample question covers it', () => {
  expect(show()).toContain('Test now')
  const covered = show('rejected', undefined, undefined, false)

  expect(covered).not.toContain('Test now')
  expect(covered).not.toContain('Grok rejected the test notice')
  expect(covered).toContain('Notify Grok when I write')
})
