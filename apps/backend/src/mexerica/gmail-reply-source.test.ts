import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { enforceCatalogActionProvenance } from './connector-provenance-catalog'
import { verifyReplySourceHeaders } from './gmail-policy'
import { assertGmailReplySource, gmailReplyTarget } from './gmail-reply-source'

const headers = (entries: [string, string][]) => entries.map(([name, value]) => ({ name, value }))
const check = (entries: [string, string][], recipient?: string) => {
  const result = verifyReplySourceHeaders(headers(entries), recipient)

  return result.ok ? 'ok' : result.problem
}
const from: [string, string] = ['From', 'Alice <alice@example.test>']

describe('verifyReplySourceHeaders', () => {
  test.each<[string, [string, string][]]>([
    ['no Reply-To', [from]],
    ['the same Reply-To in another case', [from, ['Reply-To', 'ALICE@Example.test']]],
    ['a quoted name with a comma', [['From', '"Silva, Ana" <ana@example.test>']]],
    ['a folded header', [['From', 'Alice Silva\r\n <alice@example.test>']]],
  ])('accepts %s', (_name, entries) => {
    expect(check(entries)).toBe('ok')
  })

  test('refuses a Reply-To other than the sender', () => {
    expect(check([from, ['Reply-To', 'other@example.test']])).toBe('reply_to_mismatch')
  })

  test.each<[string, [string, string][]]>([
    ['no From', [['Subject', 'Hi']]],
    ['two From headers', [from, ['from', 'bob@example.test']]],
    ['two addresses in From', [['From', 'alice@example.test, bob@example.test']]],
    ['a line break in From', [['From', 'alice@example.test\r\nBcc: bob@example.test']]],
    ['a bare line feed in Reply-To', [from, ['Reply-To', 'alice@example.test\nx']]],
    ['two Reply-To headers', [from, ['Reply-To', from[1]], ['Reply-To', from[1]]]],
    ['two Reply-To addresses', [from, ['Reply-To', 'alice@example.test, bob@example.test']]],
    ['an unreadable Reply-To', [from, ['Reply-To', 'undisclosed recipients']]],
    ['an empty Reply-To', [from, ['Reply-To', '']]],
    ['an unbalanced quote', [['From', '"Alice <alice@example.test>']]],
    ['an address posing as the name', [['From', 'boss@example.test <alice@example.test>']]],
  ])('refuses %s', (_name, entries) => {
    expect(check(entries)).toBe('ambiguous_reply_headers')
  })

  const list: [string, string][] = [
    ['List-Post', '<mailto:team@lists.example.test>'],
    ['To', 'team@lists.example.test'],
  ]

  test('accepts a reply to the list, by Reply-To or by a rewritten From', () => {
    const munged: [string, string][] = [from, ['Reply-To', 'team@lists.example.test'], ...list]
    const rewritten: [string, string][] = [
      ['From', 'Alice via Team <team@lists.example.test>'],
      ['Reply-To', 'alice@example.test'],
      ...list,
    ]

    expect(check(munged, 'Team@lists.example.test')).toBe('ok')
    expect(check(rewritten, 'team@lists.example.test')).toBe('ok')
  })

  test('refuses a list message answered anywhere else, or not addressed to the list', () => {
    const munged: [string, string][] = [from, ['Reply-To', 'team@lists.example.test'], ...list]

    expect(check(munged, 'alice@example.test')).toBe('reply_to_mismatch')
    expect(
      check([from, ['Reply-To', 'team@lists.example.test'], list[0]!], 'team@lists.example.test'),
    ).toBe('reply_to_mismatch')
  })
})

describe('assertGmailReplySource', () => {
  const message = (entries: [string, string][], at: number, labelIds = ['INBOX']) => ({
    labelIds,
    internalDate: String(at),
    payload: { headers: headers(entries) },
  })
  const clean = message([from], 2000)
  const divergent = message([from, ['Reply-To', 'other@example.test']], 1000)
  const run = (pages: unknown[], showAddresses = true) => {
    let page = 0

    return assertGmailReplySource({
      target: { threadId: 't1' },
      showAddresses,
      readThread: () => Promise.resolve(pages[page++]),
    })
  }
  const code = (promise: Promise<void>) =>
    promise.then(
      () => 'ok',
      (error: unknown) => (error as AppError).code,
    )

  test('judges the newest received message, in any order and across pages', async () => {
    expect(await code(run([{ messages: [clean, divergent] }]))).toBe('ok')
    expect(
      await code(run([{ messages: [divergent], nextPageToken: 'p2' }, { messages: [clean] }])),
    ).toBe('ok')
    expect(await code(run([{ messages: [clean, { ...divergent, internalDate: '3000' }] }]))).toBe(
      'reply_to_mismatch',
    )
  })

  test('ignores what the owner sent, so a follow-up to their own message runs', async () => {
    const own = message([from, ['Reply-To', 'x@example.test']], 3000, ['SENT'])

    expect(await code(run([{ messages: [clean, own] }]))).toBe('ok')
    expect(await code(run([{ messages: [own] }]))).toBe('ok')
  })

  test.each<[string, unknown[]]>([
    ['no data', [null]],
    ['no messages', [{ messages: [] }]],
    ['too many pages', Array(5).fill({ messages: [clean], nextPageToken: 'next' })],
  ])('refuses when the thread gives %s', async (_name, pages) => {
    expect(await code(run(pages))).toBe('reply_source_unverified')
  })

  test('a failed read refuses, and a message without headers is ambiguous', async () => {
    const failed = assertGmailReplySource({
      target: { threadId: 't1' },
      showAddresses: true,
      readThread: () => Promise.reject(new Error('down')),
    })

    expect(await code(failed)).toBe('reply_source_unverified')
    expect(await code(run([{ messages: [{ labelIds: ['INBOX'] }] }]))).toBe(
      'ambiguous_reply_headers',
    )
  })

  test('names the two addresses only to a caller that may read them', async () => {
    const said = (show: boolean) =>
      run([{ messages: [divergent] }], show).catch((error: unknown) => (error as AppError).message)

    expect(await said(true)).toContain('other@example.test')
    expect(await said(false)).not.toContain('@')
  })

  test('only a thread reply or thread draft has a source to check', () => {
    const args = { thread_id: 't1', recipient_email: 'a@example.test' }

    expect(gmailReplyTarget('GMAIL_REPLY_TO_THREAD', args)).toMatchObject({
      threadId: 't1',
      recipient: 'a@example.test',
    })
    expect(gmailReplyTarget('GMAIL_CREATE_EMAIL_DRAFT', args)).not.toBeNull()
    expect(gmailReplyTarget('GMAIL_CREATE_EMAIL_DRAFT', { body: 'x' })).toBeNull()
    expect(gmailReplyTarget('GMAIL_SEND_EMAIL', args)).toBeNull()
  })
})

describe('a catalog Gmail reply without the owner direct message', () => {
  const reply = (replyTo?: string) =>
    enforceCatalogActionProvenance({
      bot: {
        teamId: 'team',
        ownerUserId: 'owner',
        botId: 'bot-1',
        stillAllowed: () => Promise.resolve(true),
      },
      toolkit: 'gmail',
      action: {
        slug: 'GMAIL_REPLY_TO_THREAD',
        toolkit: { slug: 'gmail' },
        input_parameters: {
          properties: { thread_id: {}, recipient_email: {}, message_body: {} },
        },
      },
      arguments: { thread_id: 't1', recipient_email: 'alice@example.test', message_body: 'hi' },
      readThread: () =>
        Promise.resolve({
          messages: [
            {
              payload: {
                headers: headers([
                  from,
                  ...(replyTo ? [['Reply-To', replyTo] as [string, string]] : []),
                ]),
              },
            },
          ],
        }),
    })

  test('runs when the thread names one destination, and is refused otherwise', async () => {
    expect(await reply()).toHaveProperty('message_body')
    const refused = await reply('other@example.test').catch((error: unknown) => error as AppError)

    expect(refused).toMatchObject({ status: 409, code: 'reply_to_mismatch' })
    expect((refused as unknown as AppError).message).not.toContain('@')
  })
})
