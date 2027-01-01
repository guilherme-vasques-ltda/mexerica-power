import { expect, test } from 'bun:test'

import { systemSender } from './message-system-sender'
import { childFromThreadReportNotice, threadReportNoticeId } from './thread-report-notice'

test('an internal report notice names the same child in its message id and link', () => {
  const id = threadReportNoticeId('child-a', 'incoming')
  const metadata = systemSender('nuphos', 'Nuphos', '/teams/team-a/agent/child-a')

  expect(childFromThreadReportNotice('team-a', { id, metadata })).toBe('child-a')
  expect(childFromThreadReportNotice('team-b', { id, metadata })).toBeUndefined()
  expect(childFromThreadReportNotice('team-a', { id: 'webhook', metadata })).toBeUndefined()
  expect(
    childFromThreadReportNotice('team-a', {
      id: threadReportNoticeId('child-b', 'incoming'),
      metadata,
    }),
  ).toBeUndefined()
  expect(
    childFromThreadReportNotice('team-a', {
      id,
      metadata: systemSender('someone-else', 'Webhook', '/teams/team-a/agent/child-a'),
    }),
  ).toBeUndefined()
})
