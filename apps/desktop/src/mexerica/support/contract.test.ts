import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseTickets } from '../admin/contract.ts'

import {
  isSupportReportCardPart,
  parseSupportCapabilities,
  parseSupportReport,
  supportCardReportId,
  supportReady,
} from '../../../shared/mexerica/support.ts'
import { offersDevMention } from './dev-mention.ts'

const ID = '6b140ad20bb2753991bd2a6e'
const REPORT = {
  id: ID,
  sessionId: 'chat-1',
  kind: 'bug',
  title: 'The chat froze',
  description: 'After sending a message the chat stopped scrolling.',
  steps: '1. Open 2. Send',
  runtime: 'claude-code',
  status: 'proposed',
  expiresAt: '2026-12-17T13:00:00.000Z',
}

test('only a server that announces reports gets the card and @dev', () => {
  assert.equal(supportReady(parseSupportCapabilities({ supportTickets: 1 })), true)
  for (const body of [{}, null, { supportTickets: 0 }, { supportTickets: '1' }])
    assert.equal(supportReady(parseSupportCapabilities(body)), false)
  assert.equal(offersDevMention('de', true), true)
  assert.equal(offersDevMention('', true), true)
  assert.equal(offersDevMention('de', false), false)
  assert.equal(offersDevMention('ana', true), false)
})

test('a card part is the server’s, with nothing but the report id', () => {
  const input = { mexericaSupportReport: { reportId: ID } }

  assert.equal(supportCardReportId(input), ID)
  assert.equal(isSupportReportCardPart({ toolName: 'mexerica_support_report', input }), true)
  assert.equal(isSupportReportCardPart({ toolName: 'mexerica_report_problem', input }), false)
  assert.equal(supportCardReportId({ mexericaSupportReport: { reportId: ID, extra: 1 } }), null)
  assert.equal(supportCardReportId({ mexericaSupportReport: { reportId: '../x' } }), null)
})

test('a report reads as the server wrote it, and anything malformed is refused', () => {
  assert.deepEqual(parseSupportReport(REPORT), REPORT)
  assert.throws(() => parseSupportReport({ ...REPORT, status: 'new' }))
  assert.throws(() => parseSupportReport({ ...REPORT, id: 'x' }))
  assert.throws(() => parseSupportReport({ ...REPORT, title: 'x'.repeat(201) }))
})

test('Management reads tickets, drops unknown ones and keeps only https issue links', () => {
  const page = parseTickets({
    tickets: [
      {
        id: ID,
        kind: 'feature',
        origin: 'dev',
        title: 'T',
        description: 'D',
        status: 'in_review',
        userId: 'u',
        sentAt: '2026-12-17T12:00:00.000Z',
        issue: { identifier: 'MEP-1', url: 'https://linear.example/MEP-1' },
      },
      { id: ID, status: 'proposed' },
      { id: 'bad', status: 'new' },
      { ...REPORT, status: 'new', issue: { identifier: 'X', url: 'http://linear.example/X' } },
    ],
    next: 'nope',
  })

  assert.equal(page.tickets.length, 2)
  assert.deepEqual(page.tickets[0]?.issue, {
    identifier: 'MEP-1',
    url: 'https://linear.example/MEP-1',
  })
  assert.equal(page.tickets[1]?.issue, undefined)
  assert.equal(page.next, null)
})
