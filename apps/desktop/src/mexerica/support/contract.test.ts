import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  hasFix,
  hiddenCount,
  isJpeg,
  isSupportReportCardPart,
  parseSupportCapabilities,
  parseSupportReport,
  supportCardReportId,
  supportEditReady,
  supportImagesReady,
  supportRedactionReady,
  supportReady,
} from '../../../shared/mexerica/support.ts'
import { parseTickets } from '../admin/contract.ts'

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

test('screenshots and the follow-up come only from a server of version 2 up', () => {
  assert.equal(supportImagesReady(parseSupportCapabilities({ supportTickets: 1 })), false)
  assert.equal(supportImagesReady(parseSupportCapabilities({ supportTickets: 2 })), true)
  assert.equal(supportReady(parseSupportCapabilities({ supportTickets: 3 })), true)
})

test('the notice about removed personal data comes only from a server of version 3 up', () => {
  assert.equal(supportRedactionReady(parseSupportCapabilities({ supportTickets: 2 })), false)
  assert.equal(supportRedactionReady(parseSupportCapabilities({ supportTickets: 3 })), true)
  assert.equal(supportRedactionReady(undefined), false)
})

test('editable reports come only from a server of version 4 up', () => {
  assert.equal(supportEditReady(parseSupportCapabilities({ supportTickets: 3 })), false)
  assert.equal(supportEditReady(parseSupportCapabilities({ supportTickets: 4 })), true)
  assert.equal(supportEditReady(undefined), false)
})

test('hiddenCount counts every placeholder the masking writes', () => {
  const text =
    'mail [e-mail], key [REDACTED:api-key], home [•••], [CPF], [CNPJ], [card number], [IP address], [phone], [hidden], [link with sign-in], again [e-mail]'

  assert.equal(hiddenCount(text), 11)
  assert.equal(hiddenCount('nothing hidden here, not [e-mail or [REDACTED:x'), 0)
})

test('a sent report reads where it stands; anything strange is left out', () => {
  const sent = { ...REPORT, status: 'sent' }

  assert.deepEqual(
    parseSupportReport({ ...sent, images: 2, progress: { state: 'resolved', fixedIn: '1.2.3' } }),
    { ...sent, images: 2, progress: { state: 'resolved', fixedIn: '1.2.3' } },
  )
  assert.deepEqual(
    parseSupportReport({ ...sent, progress: { state: 'resolved', fixedIn: '<b>1</b>' } }).progress,
    { state: 'resolved' },
  )
  assert.equal(parseSupportReport({ ...sent, progress: { state: 'done' } }).progress, undefined)
  assert.equal(parseSupportReport({ ...sent, images: 9 }).images, undefined)
  assert.equal(
    parseSupportReport({ ...REPORT, progress: { state: 'received' } }).progress,
    undefined,
  )
})

test('the fix reached the app only at its version or a later one', () => {
  assert.equal(hasFix('mexerica-desktop/0.173.0', '0.173.0'), true)
  assert.equal(hasFix('mexerica-desktop/0.180.2', '0.173.0'), true)
  assert.equal(hasFix('mexerica-desktop/1.0.0', '0.173.0'), true)
  assert.equal(hasFix('mexerica-desktop/0.172.9', '0.173.0'), false)
  assert.equal(hasFix(null, '0.173.0'), false)
  assert.equal(hasFix('mexerica-desktop/0.173.0', 'latest'), false)
})

test('a screenshot is a JPEG by its bytes', () => {
  assert.equal(isJpeg(Uint8Array.from([0xff, 0xd8, 0, 0xff, 0xd9])), true)
  assert.equal(isJpeg(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), false)
})

test('Management reads the fix version and how many screenshots came, and nothing else', () => {
  const row = {
    id: ID,
    kind: 'bug',
    origin: 'bot',
    title: 'T',
    description: 'D',
    status: 'resolved',
    userId: 'u',
    sentAt: '2026-12-17T12:00:00.000Z',
  }
  const [good, odd] = parseTickets({
    tickets: [
      { ...row, fixedIn: '0.173.0', images: 2 },
      { ...row, fixedIn: '1.2.3; drop', images: -1 },
    ],
  }).tickets

  assert.equal(good?.fixedIn, '0.173.0')
  assert.equal(good?.images, 2)
  assert.equal(odd?.fixedIn, undefined)
  assert.equal(odd?.images, undefined)
})
