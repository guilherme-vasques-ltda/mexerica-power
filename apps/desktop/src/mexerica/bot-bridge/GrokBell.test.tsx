import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { GrokBell } from './GrokBell'

import type { BellTestView } from '../../../shared/mexerica/bot-bridge-receipts'

const show = (testStatus?: BellTestView['status'], failed?: 'rejected' | 'unreachable') =>
  renderToStaticMarkup(
    <GrokBell
      bell={{
        configured: true,
        on: true,
        host: 'grok.com',
        state: 'rung',
        failed,
        notifiedAt: '2026-12-20T11:08:00.000Z',
        ...(testStatus && {
          test: { status: testStatus, scheduledAt: '2026-12-20T11:09:00.000Z' },
        }),
      }}
      ready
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
  expect(show('rejected', 'rejected').match(/Grok refused the last notice/g)).toHaveLength(1)
  const offline = show('unreachable', 'unreachable')

  expect(offline.match(/Could not notify Grok/g)).toHaveLength(1)
  expect(offline).not.toContain('Mexerica tries again.')
})

test('only a confirmed test outcome describes an accepted notice', () => {
  expect(show('accepted')).toContain('Notice accepted')
  expect(show('rejected')).toContain('Grok refused the last notice')
  expect(show('unreachable')).toContain('Could not notify Grok')
})
