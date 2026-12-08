import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readWhatsappCapabilities, runWhatsapp } from './client.ts'
import { contactMatches, parseContactsPage } from './contacts.ts'
import { conversationOf, parseMessagesPage } from './messages.ts'

import type { WhatsappRequest } from './client.ts'

const ID = 'a'.repeat(24)
const NEXT = `1764950400000.${'b'.repeat(24)}`
const CAPABILITIES = {
  version: 1,
  riskNoticeVersion: 1,
  pairing: ['qr'],
  intervalMinutes: { min: 15, max: 1440 },
}
/** inbox.ts contactView, as `GET .../contacts` lists it. */
const CONTACT = {
  id: ID,
  name: 'Ana',
  maskedNumber: '+55 •• ••••-••50',
  group: false,
  marked: false,
  unread: 2,
  lastAt: '2026-12-05T10:00:00.000Z',
}

/** inbox.ts messages, as `GET .../contacts/:id/messages` pages them. */
const MESSAGE = {
  id: 'c'.repeat(24),
  fromMe: true,
  by: 'bot',
  delivery: 'unknown',
  kind: 'text',
  text: 'Olá, Ana',
  senderName: null,
  at: '2026-12-05T10:01:00.000Z',
}

class HttpError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`HTTP ${String(status)}`)
    this.status = status
  }
}

/** `routes` off: a server from before the inbox, which neither announces nor serves contacts. */
function server(routes: boolean) {
  const seen: [string, string, unknown][] = []
  const request: WhatsappRequest = async (method, path, body) => {
    seen.push([method, path, body])
    if (path === '/mexerica-whatsapp/capabilities')
      return routes ? { ...CAPABILITIES, inbox: { retentionDays: [30] } } : CAPABILITIES
    if (!routes || !path.includes('/contacts')) throw new HttpError(404)
    if (method === 'PATCH') return { ...CONTACT, ...(body as object) }
    if (path.includes('/messages')) return { messages: [MESSAGE], next: null }

    return { contacts: [CONTACT], next: path.includes('cursor') ? null : NEXT }
  }

  return { request, seen }
}

test('a server before the contact routes neither announces them nor lists any', async () => {
  const { request } = server(false)

  assert.equal((await readWhatsappCapabilities(request))?.contacts, false)
  assert.equal(await runWhatsapp(request, 't', 'b', { kind: 'contacts' }), null)
})

test('a server with them lists pages and marks one contact with only `marked`', async () => {
  const { request, seen } = server(true)

  assert.equal((await readWhatsappCapabilities(request))?.contacts, true)
  const first = await runWhatsapp(request, 't', 'b', { kind: 'contacts' })

  assert.deepEqual(first, {
    contacts: [
      {
        id: ID,
        name: 'Ana',
        maskedNumber: '+55 •• ••••-••50',
        group: false,
        marked: false,
        unread: 2,
        lastAt: '2026-12-05T10:00:00.000Z',
        last: null,
      },
    ],
    next: NEXT,
  })
  assert.equal(
    (await runWhatsapp(request, 't', 'b', { kind: 'contacts', cursor: NEXT }))?.next,
    null,
  )
  const marked = await runWhatsapp(request, 't', 'b', {
    kind: 'markContact',
    contactId: ID,
    marked: true,
  })

  assert.equal(marked.marked, true)
  assert.deepEqual(seen.slice(-3), [
    ['GET', '/mexerica-whatsapp/t/bots/b/contacts', undefined],
    ['GET', `/mexerica-whatsapp/t/bots/b/contacts?cursor=${NEXT}`, undefined],
    ['PATCH', `/mexerica-whatsapp/t/bots/b/contacts/${ID}`, { marked: true }],
  ])
})

test('ids, cursors and contacts the app cannot send back are refused or left out', async () => {
  const { request } = server(true)

  await assert.rejects(
    runWhatsapp(request, 't', 'b', { kind: 'markContact', contactId: '../x', marked: true }),
  )
  await assert.rejects(runWhatsapp(request, 't', 'b', { kind: 'contacts', cursor: 'x&y=1' }))
  assert.deepEqual(parseContactsPage({ contacts: [{ id: 'bad' }, null], next: 'nope' }), {
    contacts: [],
    next: null,
  })
  await assert.rejects(
    runWhatsapp(() => Promise.reject(new HttpError(403)), 't', 'b', { kind: 'contacts' }),
  )
})

test('a conversation reads its pages and opening it marks it read with only `read`', async () => {
  const { request, seen } = server(true)
  const page = await runWhatsapp(request, 't', 'b', { kind: 'messages', contactId: ID })

  assert.deepEqual(page?.messages[0], {
    id: 'c'.repeat(24),
    by: 'bot',
    unconfirmed: true,
    kind: 'text',
    text: 'Olá, Ana',
    senderName: null,
    at: '2026-12-05T10:01:00.000Z',
    media: null,
    transcript: null,
    stored: null,
  })
  await runWhatsapp(request, 't', 'b', { kind: 'readContact', contactId: ID })
  assert.deepEqual(seen.slice(-2), [
    ['GET', `/mexerica-whatsapp/t/bots/b/contacts/${ID}/messages`, undefined],
    ['PATCH', `/mexerica-whatsapp/t/bots/b/contacts/${ID}`, { read: true }],
  ])
  await assert.rejects(runWhatsapp(request, 't', 'b', { kind: 'messages', contactId: '../x' }))
  await assert.rejects(
    runWhatsapp(request, 't', 'b', { kind: 'messages', contactId: ID, cursor: '1?x' }),
  )
  assert.equal(
    await runWhatsapp(() => Promise.reject(new HttpError(404)), 't', 'b', {
      kind: 'messages',
      contactId: ID,
    }),
    null,
  )
})

test('a picture is shown only as base64 bytes; an older server or a gone contact shows none', async () => {
  const seen: string[] = []
  const answer =
    (body: unknown): WhatsappRequest =>
    async (_method, path) => {
      seen.push(path)

      return body
    }

  assert.equal(
    await runWhatsapp(answer({ image: 'AQID' }), 't', 'b', { kind: 'picture', contactId: ID }),
    'data:image/jpeg;base64,AQID',
  )
  assert.deepEqual(seen, [`/mexerica-whatsapp/t/bots/b/contacts/${ID}/picture`])
  for (const body of [{ image: null }, { image: 'https://pps.whatsapp.net/x' }, null])
    assert.equal(
      await runWhatsapp(answer(body), 't', 'b', { kind: 'picture', contactId: ID }),
      null,
    )
  assert.equal(
    await runWhatsapp(() => Promise.reject(new HttpError(404)), 't', 'b', {
      kind: 'picture',
      contactId: ID,
    }),
    null,
  )
  await assert.rejects(runWhatsapp(answer({}), 't', 'b', { kind: 'picture', contactId: '../x' }))
})

test('an older server: no `by`, `last` or `stored`; what came from the number was the phone', () => {
  const page = parseMessagesPage(
    {
      messages: [
        { id: 'd'.repeat(24), fromMe: true, kind: 'text', text: 'oi', at: 'x' },
        {
          id: 'e'.repeat(24),
          fromMe: false,
          kind: 'other',
          at: 'y',
          media: { type: 'audio', seconds: 4 },
        },
        { id: 'bad', at: 'z' },
      ],
      next: 'nope',
    },
    /^\d+\.[a-f0-9]{24}$/u,
  )

  assert.deepEqual(
    page.messages.map((m) => [m.by, m.unconfirmed, m.media, m.stored]),
    [
      ['phone', false, null, null],
      ['contact', false, { type: 'audio', seconds: 4 }, null],
    ],
  )
  assert.equal(page.next, null)
})

test('a saved media without a file id is not saved; a removed one keeps no id', () => {
  const page = parseMessagesPage(
    {
      messages: [
        { id: 'd'.repeat(24), kind: 'other', at: 'x', stored: { state: 'saved' } },
        { id: 'e'.repeat(24), kind: 'other', at: 'y', stored: { state: 'removed', fileId: 'f1' } },
        {
          id: 'f'.repeat(24),
          kind: 'other',
          at: 'z',
          stored: { state: 'saved', fileId: 'f-2', size: 10 },
        },
        { id: 'a'.repeat(24), kind: 'other', at: 'z', stored: { state: 'later' } },
      ],
    },
    /x/u,
  )

  assert.deepEqual(
    page.messages.map((m) => [m.stored?.state ?? null, m.stored?.fileId ?? null]),
    [
      ['not_saved', null],
      ['removed', null],
      ['saved', 'f-2'],
      [null, null],
    ],
  )
})

test('a transcript split across pages shows once, whole, newest message first', () => {
  const at = '2026-12-05T10:00:00.000Z'
  const voice = {
    id: 'v',
    by: 'contact',
    unconfirmed: false,
    kind: 'other',
    text: null,
    senderName: null,
    at,
    media: null,
    stored: null,
  } as const
  const newer = { ...voice, id: 'n', transcript: null }

  assert.deepEqual(
    conversationOf([
      { messages: [newer, { ...voice, transcript: 'Bom ' }], next: 'a' },
      { messages: [{ ...voice, transcript: 'dia' }], next: null },
    ]).map((m) => [m.id, m.transcript]),
    [
      ['n', null],
      ['v', 'Bom dia'],
    ],
  )
})

test('search looks at the name, the masked number and the newest message, without accents', () => {
  const ana = {
    id: ID,
    name: 'Ana Conceição',
    maskedNumber: '+55 •• ••••-••50',
    group: false,
    marked: false,
    unread: 0,
    lastAt: null,
    last: { by: 'contact', text: 'Orçamento do jardim', media: null },
  } as const

  for (const query of ['', 'conceicao', 'ANA', '50', 'orcamento', 'JARDIM'])
    assert.ok(contactMatches(ana, query), query)
  for (const query of ['maria', '99', 'piscina']) assert.ok(!contactMatches(ana, query), query)
  assert.ok(!contactMatches({ ...ana, last: null }, 'jardim'))
  const [long] = parseContactsPage({
    contacts: [{ id: ID, last: { by: 'contact', text: 'x'.repeat(300) } }],
  }).contacts

  assert.equal(long?.last?.text?.length, 200)
  const [emoji] = parseContactsPage({
    contacts: [{ id: ID, last: { by: 'contact', text: '😀'.repeat(250) } }],
  }).contacts

  assert.equal(emoji?.last?.text, '😀'.repeat(200))
})
