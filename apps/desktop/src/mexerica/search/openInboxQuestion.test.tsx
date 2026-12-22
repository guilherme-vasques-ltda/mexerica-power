import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { inboxSearch, setInboxSearch } from '../../views/inbox/inboxSelection'

import { openInboxQuestion } from './inboxSearch'

import type { InboxQuestion } from '../../views/inbox/inboxItems'

const row = (id: string, question: string) =>
  ({
    conversation: { sessionId: 's', title: 'Weekly report' },
    request: { id, question },
  }) as unknown as InboxQuestion

test('a search that hides the target is cleared for that team only', () => {
  setInboxSearch('team-a', 'invoice')
  setInboxSearch('team-b', 'invoice')
  openInboxQuestion('team-a', row('q1', 'Send the report?'), () => {})
  assert.equal(inboxSearch('team-a'), '')
  assert.equal(inboxSearch('team-b'), 'invoice')
  setInboxSearch('team-b', '')
})

test('a search that still shows the target is left as typed', () => {
  setInboxSearch('team-a', 'report')
  let opened = ''

  openInboxQuestion('team-a', row('q2', 'Send the report?'), (key) => {
    opened = key
  })
  assert.equal(inboxSearch('team-a'), 'report')
  assert.equal(opened, 'team.inbox')
  setInboxSearch('team-a', '')
})
