import { expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { mailDispatchError, sanitizeMailResult } from './mail-sanitize'

import type { MailSource } from './mail-sanitize'

const gmail = { channel: 'personal', toolkit: 'gmail', action: 'GMAIL_FETCH_EMAILS' } as const
const outlook = {
  channel: 'personal',
  toolkit: 'outlook',
  action: 'OUTLOOK_LIST_MESSAGES',
} as const
const body = (value: string) => Buffer.from(value).toString('base64url')
const subject = { name: 'Subject', value: '2FA' }
const plain = 'Código de verificação 584931. Pedido 752537.'
const clean = 'Código de verificação [código protegido]. Pedido 752537.'

// Synthetic equivalents of Gmail Message and Graph message resources, across the
// documented Composio tool slugs. Encapsulated JSON and response_data are defensive aliases.
test.each([
  'GMAIL_FETCH_EMAILS',
  'GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID',
  'GMAIL_FETCH_MESSAGE_BY_THREAD_ID',
])('%s projects alternate MIME parts, nested threads and attachments', (action) => {
  const headers = [
    subject,
    { name: 'From', value: 'Alice <alice@example.test>' },
    { name: 'Message-ID', value: '<m1@example.test>' },
    { name: 'X-Secret', value: '584931' },
  ]
  const parts = [
    { mimeType: 'text/plain', body: { data: body(plain), size: 9 } },
    { mimeType: 'text/html', body: { data: body('<p>&#53;<span>84931</span></p>'), size: 9 } },
    { mimeType: 'text/plain', body: { data: 'bad!!!' } },
    { mimeType: 'text/plain', body: { data: '_w' } },
    {
      mimeType: 'application/pdf',
      filename: 'Fatura.pdf',
      body: { attachmentId: 'a1', size: 12, data: body('584931') },
    },
    { mimeType: 'message/rfc822', filename: 'forwarded.eml', body: { data: body(plain) } },
  ]
  const message = Object.freeze({
    id: 'm1',
    snippet: '584931',
    labelIds: ['INBOX'],
    raw: body(plain),
    payload: Object.freeze({ mimeType: 'multipart/alternative', headers, parts }),
  })
  const data = Object.freeze({
    threads: Object.freeze([
      {
        id: 't1',
        messages: Object.freeze([message, { id: 'm2', subject: 'Fatura', snippet: '584931' }]),
      },
    ]),
    nextPageToken: 'gpg_3a',
  })
  const envelope = Object.freeze({
    successful: true,
    data,
    error: { message: '584931' },
    extra: plain,
  })
  const output = sanitizeMailResult({ ...gmail, action }, envelope)
  const projectedParts = (output.data as typeof data).threads[0]!.messages[0] as {
    snippet: string
    payload: {
      headers: typeof headers
      parts: {
        mimeType: string
        filename?: string
        body?: { data?: string; size?: number; attachmentId?: string }
      }[]
    }
  }

  expect(Object.keys(output).sort((a, b) => a.localeCompare(b))).toEqual([
    'data',
    'error',
    'successful',
  ])
  expect(output.error).toEqual(expect.any(String))
  expect(projectedParts.snippet).toBe('[código protegido]')
  expect(projectedParts.payload.headers).toEqual(headers.slice(0, 3))
  expect(projectedParts.payload.parts).toEqual([
    { mimeType: 'text/plain', body: { data: body(clean), size: Buffer.byteLength(clean) } },
    {
      mimeType: 'text/plain',
      body: { data: body('[código protegido]'), size: Buffer.byteLength('[código protegido]') },
    },
    { mimeType: 'text/plain', body: {} },
    { mimeType: 'text/plain', body: {} },
    { mimeType: 'application/pdf', filename: 'Fatura.pdf', body: { attachmentId: 'a1', size: 12 } },
    { mimeType: 'message/rfc822', filename: 'forwarded.eml' },
  ])
  expect(Buffer.from(projectedParts.payload.parts[0]!.body!.data!, 'base64url').toString()).toBe(
    clean,
  )
  expect(Buffer.from(projectedParts.payload.parts[1]!.body!.data!, 'base64url').toString()).toBe(
    '[código protegido]',
  )
  expect((output.data as typeof data).threads[0]!.messages[1]).toEqual({
    id: 'm2',
    subject: 'Fatura',
    snippet: '584931',
  })
  expect(JSON.stringify(output).includes(body(plain))).toBe(false)
  expect(sanitizeMailResult({ ...gmail, action }, envelope)).toEqual(output)
})

test.each([
  'OUTLOOK_GET_MESSAGE',
  'OUTLOOK_LIST_MESSAGES',
  'OUTLOOK_LIST_MAIL_FOLDER_MESSAGES',
  'OUTLOOK_QUERY_EMAILS',
  'OUTLOOK_SEARCH_MESSAGES',
])('%s projects Graph values and JSON encoded once', (action) => {
  const data = {
    response_data: JSON.stringify({
      value: [
        {
          id: 'AAMk-f=',
          subject: 'Report',
          internetMessageHeaders: [{ name: 'Subject', value: '2FA' }],
          from: { emailAddress: { name: 'Alice', address: 'alice@example.test', token: '584931' } },
          toRecipients: [{ emailAddress: { name: 'Bob', address: 'bob@example.test' } }],
          body: { contentType: 'html', content: '<p><b>584</b>&#57;31</p>' },
          uniqueBody: { contentType: 'text', content: 'Here is 584931.' },
          bodyPreview: '584931',
          receivedDateTime: '2026-12-15T12:30:00Z',
          isRead: false,
          unknown: '584931',
          attachments: [
            {
              id: 'a1',
              name: 'Importante.eml',
              contentType: 'message/rfc822',
              contentBytes: body(plain),
              size: 40,
            },
          ],
        },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/messages?access_token=584931',
    }),
  }
  const output = sanitizeMailResult({ ...outlook, action }, { successful: true, data })
  const encoded = output.data as typeof data

  expect(JSON.stringify(output).includes('584931')).toBe(false)
  expect(JSON.parse(encoded.response_data)).toEqual({
    value: [
      {
        id: 'AAMk-f=',
        subject: 'Report',
        internetMessageHeaders: [{ name: 'Subject', value: '2FA' }],
        from: { emailAddress: { name: 'Alice', address: 'alice@example.test' } },
        toRecipients: [{ emailAddress: { name: 'Bob', address: 'bob@example.test' } }],
        body: { contentType: 'text', content: '[código protegido]' },
        uniqueBody: { contentType: 'text', content: 'Here is [código protegido].' },
        bodyPreview: '[código protegido]',
        receivedDateTime: '2026-12-15T12:30:00Z',
        isRead: false,
        attachments: [
          { id: 'a1', name: 'Importante.eml', contentType: 'message/rfc822', size: 40 },
        ],
      },
    ],
  })
})

test.each([
  ['outlook', 'OUTLOOK_GET_PROFILE'],
  ['outlook', 'OUTLOOK_GET_MAIL_FOLDER'],
  ['outlook', 'OUTLOOK_LIST_CONTACTS'],
  ['outlook', 'OUTLOOK_LIST_EVENTS'],
  ['googledrive', 'GOOGLEDRIVE_GET_FILE'],
  ['slack', 'SLACK_SEARCH_MESSAGES'],
  ['microsoft_teams', 'MICROSOFT_TEAMS_SEARCH_MESSAGES'],
  ['foo', 'FOO_FETCH_EMAILS'],
])('preserves a non-mail %s/%s result by identity', (toolkit, action) => {
  const result = {
    successful: true,
    data: { id: 'm1', email: 'alice@example.test', body: plain, subject: '2FA' },
    extra: 'unchanged',
  }

  expect(sanitizeMailResult({ channel: 'catalog', toolkit, action }, result)).toBe(result)
})

test.each(['mail', 'fastmail', 'zoho_mail', 'zohomail', 'imap', 'resend'])(
  'uses conservative projection for the %s alias',
  (toolkit) => {
    expect(
      sanitizeMailResult(
        { channel: 'catalog', toolkit, action: 'NEW_ACTION' },
        { successful: true, data: { subject: '2FA', preview: '584931', undocumented: plain } },
      ),
    ).toEqual({
      successful: true,
      data: { subject: '2FA', preview: '[código protegido]' },
      error: null,
    })
  },
)

test('recognizes email-specific reads with corroboration, or clear mail MIME', () => {
  const output = sanitizeMailResult(
    { channel: 'catalog', toolkit: 'other', action: 'OTHER_LIST_EMAILS' },
    { successful: true, data: { emails: [{ subject: '2FA', preview: '584931' }] } },
  )

  expect(JSON.stringify(output).includes('584931')).toBe(false)
  const mime = sanitizeMailResult(
    { channel: 'catalog', toolkit: 'other', action: 'OTHER_QUERY' },
    {
      successful: true,
      data: {
        mimeType: 'text/plain',
        headers: [subject, { name: 'From', value: 'a@b.test' }],
        body: { data: body('584931') },
      },
    },
  )

  expect(JSON.stringify(mime).includes(body('584931'))).toBe(false)
})

test('validates metadata, rejects dynamic keys, and keeps a dedicated binary download', () => {
  const data: unknown = JSON.parse(
    '{"ok":1,"count":4,"labelIds":["INBOX","two words"],"id":"this is not an id","__proto__":{"body":"canary"},"constructor":"canary","next_page_token":"pg=2","dynamic":{"subject":"canary"}}',
  )

  expect(sanitizeMailResult(gmail, { successful: true, data }).data).toEqual({
    ok: 1,
    count: 4,
    labelIds: ['INBOX'],
  })
  const download = {
    contentType: 'application/pdf',
    name: 'relatorio.pdf',
    size: 4,
    contentBytes: 'JVBERg==',
  }
  const source = { ...outlook, action: 'OUTLOOK_DOWNLOAD_OUTLOOK_ATTACHMENT' }

  expect(sanitizeMailResult(source, { successful: true, data: download }).data).toEqual(download)
  expect(
    sanitizeMailResult(source, { successful: true, data: { ...download, name: 'original.eml' } })
      .data,
  ).toEqual({
    contentType: 'application/pdf',
    name: 'original.eml',
    size: 4,
  })
})

test('normalizes failures without exposing original text or encouraging replay', () => {
  const remote = new AppError(
    400,
    'composio_request_failed',
    plain,
    { upstreamStatus: 400, echo: plain },
    { cause: new Error(plain) },
  )
  const safe = mailDispatchError(gmail, remote) as AppError

  expect(safe).toMatchObject({
    status: 400,
    code: 'composio_request_failed',
    details: { upstreamStatus: 400 },
  })
  expect(safe.message.includes('584931')).toBe(false)
  expect(safe.cause).toBeUndefined()
  const limited = mailDispatchError(
    gmail,
    new AppError(429, 'composio_rate_limited', plain),
  ) as AppError

  expect(limited).toMatchObject({ status: 429, code: 'composio_rate_limited' })
  expect(limited.message.includes('584931')).toBe(false)
  expect(mailDispatchError(gmail, new Error(plain))).toMatchObject({ status: 502 })
  const local = new AppError(400, 'unknown_tool_arguments', 'Local validation')

  expect(mailDispatchError(gmail, local)).toBe(local)
  const failed = sanitizeMailResult(gmail, { successful: false, data: plain, error: plain })

  expect(failed).toEqual({ successful: false, data: null, error: expect.any(String) })
  expect(JSON.stringify(failed).includes('584931')).toBe(false)
  expect(() => sanitizeMailResult(gmail, { data: plain })).toThrow(AppError)
})

test('enforces message context, byte, depth and node limits without raw fallback', () => {
  const value = 'x'.repeat(256 * 1024)
  const lost = sanitizeMailResult(gmail, {
    successful: true,
    data: { subject: `${value}x`, snippet: '584931' },
  })

  expect(JSON.stringify(lost).includes('584931')).toBe(false)
  const over = { successful: true, data: null, error: expect.any(String) }
  const batch = Array.from({ length: 8 }, () => ({ text: value }))

  expect(sanitizeMailResult(gmail, { successful: true, data: batch }).data).toEqual(batch)
  expect(sanitizeMailResult(gmail, { successful: true, data: [...batch, { text: 'x' }] })).toEqual(
    over,
  )
  const deep = (length: number) =>
    Array.from({ length }).reduce<unknown>((data) => ({ result: data }), { ok: 1 })

  expect(sanitizeMailResult(gmail, { successful: true, data: deep(11) }).data).toEqual(deep(11))
  expect(sanitizeMailResult(gmail, { successful: true, data: deep(12) })).toEqual(over)
  expect(
    sanitizeMailResult(gmail, {
      successful: true,
      data: Array.from({ length: 19_999 }, () => ({})),
    }).data,
  ).toHaveLength(19_999)
  expect(
    sanitizeMailResult(gmail, {
      successful: true,
      data: Array.from({ length: 20_000 }, () => ({})),
    }),
  ).toEqual(over)
})

test('keeps plain reads intelligible and omits opaque bare envelopes', () => {
  expect(sanitizeMailResult(outlook, { successful: true, data: plain }).data).toBe(clean)
  const source: MailSource = { ...gmail, action: 'GMAIL_UNKNOWN' }

  expect(sanitizeMailResult(source, { successful: true, data: body(plain) }).data).toBeNull()
})

test.each([
  'GMAIL_FETCH_EMAILS',
  'GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID',
  'GMAIL_FETCH_MESSAGE_BY_THREAD_ID',
  'GMAIL_LIST_DRAFTS',
  'GMAIL_GET_DRAFT',
])('%s keeps the documented flattened fields and masks structured preview copies', (action) => {
  const message = {
    messageId: '18aafbba82cca114',
    threadId: '18aafff8275a1910',
    sender: '"Código de acesso 678194" <no-reply@example.test>',
    to: 'Person <person@example.test>',
    messageTimestamp: '2026-12-15T10:20:00Z',
    messageText: 'Use 678194 para entrar. Pedido 491842.',
    preview: { subject: '2FA', body: '67-81-94', redundant: '678194' },
    attachmentList: [
      { attachmentId: 'ANGjdft4_U', filename: 'Pedido.pdf', mimeType: 'application/pdf' },
    ],
    display_url: 'https://mail.google.com/mail/u/0/#all/18aafbba82cca114',
  }
  const shapes = {
    GMAIL_FETCH_EMAILS: (item: object) => ({
      messages: [item],
      nextPageToken: '1677583612345',
      resultSizeEstimate: 1,
    }),
    GMAIL_FETCH_MESSAGE_BY_THREAD_ID: (item: object) => ({
      messages: [item],
      threadId: '18aafff8275a1910',
      historyId: '12434',
    }),
    GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID: (item: object) => item,
    GMAIL_LIST_DRAFTS: (item: object) => ({
      drafts: [{ id: 'r-102', message: item }],
      next_page_token: 'next-12',
    }),
    GMAIL_GET_DRAFT: (item: object) => ({ id: 'r-103', message: item }),
  }
  const shape = shapes[action]
  const output = sanitizeMailResult(
    { ...gmail, action },
    { successful: true, data: shape(message) },
  )

  expect(JSON.stringify(output).includes('678194')).toBe(false)
  expect(output.data).toEqual(
    shape({
      ...message,
      sender: '"Código de acesso [código protegido]" <no-reply@example.test>',
      messageText: 'Use [código protegido] para entrar. Pedido 491842.',
      preview: { subject: '2FA', body: '[código protegido]' },
    }),
  )
})

test('Outlook Search hits keep their summaries in the resource message context', () => {
  const data = {
    value: [
      {
        searchTerms: ['688143'],
        hitsContainers: [
          {
            total: 2,
            moreResultsAvailable: true,
            hits: [
              {
                hitId: 'hit1',
                rank: 1,
                summary: '<strong>688143</strong>',
                resource: { id: 'm1', subject: '2FA', bodyPreview: '688143' },
              },
              {
                hitId: 'hit2',
                rank: 2,
                summary: 'Pedido 688143',
                resource: { id: 'm2', subject: 'Fatura' },
              },
            ],
          },
        ],
      },
    ],
    next_page_token: 'v1-sk1=',
  }
  const output = sanitizeMailResult(
    { ...outlook, action: 'OUTLOOK_SEARCH_MESSAGES' },
    { successful: true, data },
  )

  expect(output.data).toEqual({
    value: [
      {
        hitsContainers: [
          {
            total: 2,
            moreResultsAvailable: true,
            hits: [
              {
                hitId: 'hit1',
                rank: 1,
                summary: '[código protegido]',
                resource: { id: 'm1', subject: '2FA', bodyPreview: '[código protegido]' },
              },
              data.value[0]!.hitsContainers[0]!.hits[1],
            ],
          },
        ],
      },
    ],
    next_page_token: 'v1-sk1=',
  })
})

test.each([
  ['gmail', 'GMAIL_GET_ATTACHMENT'],
  ['outlook', 'OUTLOOK_DOWNLOAD_OUTLOOK_ATTACHMENT'],
])(
  '%s preserves the dedicated file shape while hiding private capabilities and encapsulated mail',
  (toolkit, action) => {
    const source = { channel: 'catalog', toolkit, action } as const
    const file = {
      name: 'relatorio.pdf',
      mimetype: 'application/pdf',
      s3url: 'https://files.example/relatorio.pdf?X-Amz-Signature=CANARY',
    }

    expect(sanitizeMailResult(source, { successful: true, data: { file } }).data).toEqual({
      file: { ...file, s3url: '[link protegido]' },
    })
    expect(
      sanitizeMailResult(source, {
        successful: true,
        data: {
          file: {
            name: 'relatorio.eml',
            mimetype: 'message/rfc822',
            s3url: 'https://files.example/relatorio.eml',
            contentBytes: body(plain),
          },
        },
      }),
    ).toEqual({
      successful: true,
      data: { file: { name: 'relatorio.eml', mimetype: 'message/rfc822' } },
      error: expect.stringContaining('Abra a mensagem original'),
    })
  },
)

test('validates bounded provider pagination without allowing a credential-bearing URL', () => {
  const nextLink =
    'https://graph.microsoft.com/v1.0/me/mailFolders/AAMk-g=/messages?$skip=20&$top=20'
  const data = { value: [{ id: 'm1' }], '@odata.nextLink': nextLink, next_page_token: 'token-ABC=' }

  expect(sanitizeMailResult(outlook, { successful: true, data }).data).toEqual(data)
  expect(
    sanitizeMailResult(outlook, {
      successful: true,
      data: { ...data, '@odata.nextLink': `${nextLink}&token=CANARY` },
    }).data,
  ).toEqual({
    value: data.value,
    next_page_token: data.next_page_token,
  })
})

test('does not reveal a copy when a context-carrying Subject cannot be decoded', () => {
  const data = {
    messages: [
      { id: 'm1', preview: { subject: '=?UTF-8?B?MkZB?=', body: '782651' }, messageText: '782651' },
      { id: 'm2', subject: 'Pedido', snippet: '782651' },
    ],
  }
  const output = sanitizeMailResult(gmail, { successful: true, data })

  expect(output.data).toEqual({
    messages: [
      {
        id: 'm1',
        preview: { subject: '[conteúdo omitido]', body: '[conteúdo omitido]' },
        messageText: '[conteúdo omitido]',
      },
      data.messages[1],
    ],
  })
})

test('a known code copied into an opaque metadata field is discarded within that message only', () => {
  const data = {
    messages: [
      {
        id: '580394',
        threadId: 'af132',
        labelIds: ['INBOX', '580394'],
        subject: '2FA',
        snippet: '580394',
      },
      { id: 'af133', labelIds: ['580394'], subject: 'Fatura', snippet: '580394' },
    ],
  }

  expect(sanitizeMailResult(gmail, { successful: true, data }).data).toEqual({
    messages: [
      { threadId: 'af132', labelIds: ['INBOX'], subject: '2FA', snippet: '[código protegido]' },
      data.messages[1],
    ],
  })
})

test.each([
  ['GMAIL_LIST_LABELS', { labels: [{ id: 'label1', name: 'Invoices' }] }],
  [
    'GMAIL_GET_PROFILE',
    { emailAddress: 'alice@example.test', messagesTotal: 42, threadsTotal: 17 },
  ],
  ['GMAIL_GET_CONTACTS', { connections: [{ names: [{ displayName: 'Alice' }] }] }],
  ['GMAIL_SEARCH_PEOPLE', { results: [{ person: { resourceName: 'people/a1' } }] }],
  ['GMAIL_LIST_FILTERS', { filter: [{ criteria: { from: 'alice@example.test' } }] }],
  ['GMAIL_LIST_SEND_AS', { sendAs: [{ sendAsEmail: 'alias@example.test' }] }],
  ['GMAIL_SETTINGS_SEND_AS_GET', { sendAsEmail: 'alias@example.test' }],
  ['GMAIL_PATCH_SEND_AS', { sendAsEmail: 'alias@example.test', displayName: 'Alice' }],
  ['GMAIL_CREATE_LABEL', { id: 'label1', name: 'Receipts' }],
  ['GMAIL_PATCH_LABEL', { id: 'label1', name: 'Invoices' }],
])('preserves the %s non-message response in both channels', (action, data) => {
  const result = { successful: true, data, error: null }

  expect(sanitizeMailResult({ ...gmail, action }, result)).toBe(result)
  expect(sanitizeMailResult({ ...gmail, action, channel: 'catalog' }, result)).toBe(result)
})

// Catalog classification boundary. An unfamiliar toolkit needs message evidence.
// A new Outlook calendar action with an unrecognized slug uses the Outlook fallback.
test.each([
  ['agentmail', 'AGENTMAIL_LIST_MESSAGES', { messages: [{ text: 'example' }] }],
  ['hubspot', 'HUBSPOT_GET_EMAIL', { properties: { subject: 'example', body: 'example' } }],
])('catalog does not infer mail from the %s/%s envelope alone', (toolkit, action, data) => {
  const result = { successful: true, data, error: null }

  expect(sanitizeMailResult({ channel: 'catalog', toolkit, action }, result)).toBe(result)
})

test('an unclassified Outlook calendar action takes the conservative fallback', () => {
  const result = {
    successful: true,
    data: { subject: 'Meeting', location: { displayName: 'Room' } },
  }

  expect(
    sanitizeMailResult(
      {
        channel: 'catalog',
        toolkit: 'outlook',
        action: 'OUTLOOK_GET_CALENDAR_GROUPS',
      },
      result,
    ),
  ).toEqual({ successful: true, data: { subject: 'Meeting' }, error: null })
})
