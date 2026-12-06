import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readWhatsappCapabilities, runWhatsapp } from './client.ts'
import { parseContactsPage } from './contacts.ts'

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
    if (method === 'PATCH') return { ...CONTACT, marked: (body as { marked: boolean }).marked }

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
      { id: ID, name: 'Ana', maskedNumber: '+55 •• ••••-••50', group: false, marked: false },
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
