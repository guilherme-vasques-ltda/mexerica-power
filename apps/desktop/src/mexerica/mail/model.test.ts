// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import {
  formatRecipients,
  forwardDraft,
  listedMessages,
  mergeInboxes,
  messageKey,
  parseRecipients,
  replyAllTo,
  replyDraft,
  selectionBatches,
} from './model.ts'

import type { Message, MessageSummary } from '../../../shared/mexerica/mail-contract.ts'

const summary = (accountId: string, id: string, day: number): MessageSummary => ({
  id,
  accountId,
  from: [{ name: 'Ana', address: 'ana@example.com' }],
  to: [],
  subject: id,
  date: `2026-01-${String(day).padStart(2, '0')}T12:00:00.000Z`,
  read: true,
  starred: false,
  answered: false,
  hasAttachments: false,
})
const ids = (messages: MessageSummary[]) => messages.map((message) => message.id)

test('addresses with quoted names survive a round trip and wrong ones are flagged', () => {
  const people = [
    { name: 'Silva, Ana', address: 'ana@example.com' },
    { name: '', address: 'bo@example.test' },
  ]

  assert.deepEqual(parseRecipients(formatRecipients(people)), { people, invalid: false })
  assert.equal(parseRecipients('ana@example.com; nope').invalid, true)
})

test('all accounts merge by date, and older mail waits until it cannot jump the list', () => {
  const merged = mergeInboxes([
    { messages: [summary('a', 'a9', 9), summary('a', 'a7', 7)], more: true },
    { messages: [summary('b', 'b8', 8), summary('b', 'b2', 2)], more: false },
  ])

  assert.deepEqual(ids(merged.messages), ['a9', 'b8', 'a7'])
  assert.equal(merged.more, true)
  assert.deepEqual(
    ids(
      listedMessages([
        {
          cursors: { a: 'next', b: null },
          inboxes: [
            { accountId: 'a', messages: [summary('a', 'a9', 9), summary('a', 'a7', 7)] },
            { accountId: 'b', messages: [summary('b', 'b8', 8), summary('b', 'b2', 2)] },
          ],
        },
        { cursors: { a: null }, inboxes: [{ accountId: 'a', messages: [summary('a', 'a1', 1)] }] },
      ]),
    ),
    ['a9', 'b8', 'a7', 'b2', 'a1'],
  )
})

test('a selection across accounts becomes one request per account and per 200', () => {
  const messages = [
    ...Array.from({ length: 201 }, (_, index) => summary('a', `a${String(index)}`, 1)),
    summary('b', 'same', 1),
    summary('c', 'same', 1),
  ]
  const selected = new Set(messages.filter((m) => m.accountId !== 'c').map(messageKey))
  const batches = selectionBatches(messages, selected)

  assert.deepEqual(
    batches.map((batch) => [batch.accountId, batch.messageIds.length]),
    [
      ['a', 200],
      ['a', 1],
      ['b', 1],
    ],
  )
})

type ReplyAllCase = Record<'own' | 'from' | 'replyTo' | 'to' | 'cc', string[]> & {
  name: string
  expect: { to: string[]; cc: string[]; hiddenCopy: boolean }
}
const cases = JSON.parse(
  await readFile(
    new URL('../../../shared/mexerica/mail-reply-all-cases.json', import.meta.url),
    'utf8',
  ),
) as ReplyAllCase[]

for (const { name, own, expect, ...message } of cases)
  test(`answering everyone: ${name}`, () => {
    const people = (list: string[]) => list.map((address) => ({ name: '', address }))
    const { to, cc, hiddenCopy } = replyAllTo(
      {
        from: people(message.from),
        replyTo: people(message.replyTo),
        to: people(message.to),
        cc: people(message.cc),
      },
      own,
    )
    const addresses = (list: { address: string }[]) => list.map(({ address }) => address)

    assert.deepEqual({ to: addresses(to), cc: addresses(cc), hiddenCopy }, expect)
  })

test('a forwarded message keeps its words under the heading and starts with nobody', () => {
  const draft = forwardDraft(
    {
      ...summary('a', 'm1', 1),
      cc: [],
      replyTo: [],
      text: 'Hello\n',
      html: null,
      blockedImages: 0,
      truncated: false,
      attachments: [],
    },
    'Heading',
  )

  assert.deepEqual([draft.to, draft.cc, draft.bcc], [[], [], []])
  assert.equal(draft.subject, 'Fwd: m1')
  assert.equal(draft.text, '\n\nHeading\n\nHello')
  assert.equal(draft.forward, 'm1')
  assert.equal(draft.replyTo, undefined)
})

test('a reply goes to Reply-To and quotes the text, never the HTML', () => {
  const message: Message = {
    ...summary('a', 'm1', 1),
    cc: [],
    replyTo: [{ name: '', address: 'list@example.com' }],
    text: 'Hello\n\nBye\n',
    html: '<p>secret markup</p>',
    blockedImages: 0,
    truncated: false,
    attachments: [],
  }
  const draft = replyDraft(message, 'Ana wrote:')

  assert.deepEqual(draft.to, message.replyTo)
  assert.equal(draft.subject, 'Re: m1')
  assert.equal(draft.text, '\n\nAna wrote:\n> Hello\n>\n> Bye')
  assert.equal(draft.replyTo, 'm1')
  const sent = { ...message, replyTo: [], to: [{ name: 'Bo', address: 'bo@example.com' }] }

  assert.deepEqual(replyDraft(sent, 'Ana wrote:', 'ANA@example.com').to, sent.to)
  assert.deepEqual(replyDraft(sent, 'Ana wrote:', 'me@example.com').to, sent.from)
})
