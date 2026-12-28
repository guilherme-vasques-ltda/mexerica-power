import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pairingStreamReader, readWhatsappCapabilities, runWhatsapp } from './client.ts'
import {
  parseDisconnect,
  parseTranscriptionCapabilities,
  parseWhatsappCapabilities,
  parseWhatsappNumber,
} from './contract.ts'

import type { TranscriptionChange, WhatsappRequest } from './client.ts'
import type { PairingEvent } from './contract.ts'

/** What a server with the area on answers today (capabilities.ts, routes.ts numberView). */
const CAPABILITIES = {
  version: 1,
  official: false,
  riskNoticeVersion: 1,
  pairing: ['qr', 'code'],
  wake: ['on-demand', 'each-message', 'interval'],
  power: ['view', 'reply-direct', 'reply-groups'],
  sendModes: ['ask', 'auto'],
  intervalMinutes: { min: 15, max: 1440 },
  defaults: { wake: 'on-demand', intervalMinutes: 60, power: 'view', sendMode: 'ask' },
  disconnect: { result: true, local: true },
  inbox: { retentionDays: [7, 30, 90], defaultRetentionDays: 30 },
  botTools: { replyLimits: {} },
}
/** routes.ts transcriptionOffer with the service on; `{}` when it is off. */
const TRANSCRIPTION_OFFER = {
  transcription: {
    version: 1,
    media: ['audio', 'video'],
    contacts: ['marked', 'all'],
    defaults: { audio: false, video: false, contacts: 'marked' },
    managed: true,
  },
}
const NUMBER = {
  state: 'connected',
  maskedNumber: '+55 •• ••••-••50',
  pairedAt: '2026-12-01T10:00:00.000Z',
  settings: {
    wake: 'on-demand',
    intervalMinutes: 60,
    power: 'view',
    sendMode: 'ask',
    retentionDays: 30,
    replyLimits: {},
  },
  riskAccepted: true,
}

class HttpError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`HTTP ${String(status)}`)
    this.status = status
  }
}

type Server = { area: boolean; refusal?: unknown; transcription: boolean; pending?: boolean }

/** A fake server: `area` off answers 404 everywhere, as one from before WhatsApp. */
function server(options: Server) {
  const seen: { method: string; path: string; body?: unknown }[] = []
  const request: WhatsappRequest = async (method, path, body) => {
    seen.push({ method, path, body })
    if (!options.area) throw new HttpError(404)
    if (path === '/mexerica-whatsapp/capabilities') return CAPABILITIES
    if (path === '/agent/mexerica-transcription/capabilities')
      return options.transcription ? TRANSCRIPTION_OFFER : {}
    if (path.endsWith('/transcription')) {
      if (!options.transcription) throw new HttpError(404)
      const answer = {
        transcription: { audio: true, video: false, contacts: 'marked' },
        ready: true,
      }

      return method === 'PUT' && options.pending ? { ...answer, pending: true } : answer
    }
    if (path.endsWith('/pair/code')) return { code: 'ABCD1234' }
    const number =
      options.refusal === undefined ? NUMBER : { ...NUMBER, turnRefusal: options.refusal }

    return method === 'DELETE' ? { ...number, state: 'off', result: 'forgotten' } : number
  }

  return { request, seen }
}

test('an old server, or one with the area off, has no WhatsApp at all', async () => {
  const { request, seen } = server({ area: false, transcription: false })

  assert.equal(await readWhatsappCapabilities(request), null)
  assert.deepEqual(
    seen.map((call) => call.path),
    ['/mexerica-whatsapp/capabilities', '/agent/mexerica-transcription/capabilities'],
  )
})

test('a server with the area reads its offer, and an unknown version or shape hides it', async () => {
  const { request } = server({ area: true, transcription: true })
  const offer = await readWhatsappCapabilities(request)

  assert.deepEqual(offer, {
    riskNoticeVersion: 1,
    pairing: ['qr', 'code'],
    wake: ['on-demand', 'each-message', 'interval'],
    power: ['view', 'reply-direct', 'reply-groups'],
    sendModes: ['ask', 'auto'],
    intervalMinutes: { min: 15, max: 1440 },
    disconnectLocal: true,
    mediaStored: false,
    historyChoice: false,
    retentionDays: [7, 30, 90],
    pictures: false,
    contacts: true,
    transcription: { media: ['audio', 'video'], contacts: ['marked', 'all'] },
  })
  assert.equal(
    parseWhatsappCapabilities({ ...CAPABILITIES, inbox: { sent: true, stored: true } })
      ?.mediaStored,
    true,
  )
  assert.equal(
    parseWhatsappCapabilities({ ...CAPABILITIES, inbox: { sent: true } })?.mediaStored,
    false,
  )
  assert.equal(
    parseWhatsappCapabilities({ ...CAPABILITIES, inbox: { sent: true, history: true } })
      ?.historyChoice,
    true,
  )
  assert.equal(
    parseWhatsappCapabilities({ ...CAPABILITIES, inbox: { sent: true, pictures: true } })?.pictures,
    true,
  )
  assert.equal(parseWhatsappCapabilities({ ...CAPABILITIES, version: 2 }), null)
  assert.equal(parseWhatsappCapabilities({ ...CAPABILITIES, pairing: ['nfc'] }), null)
  assert.equal(parseWhatsappCapabilities(undefined), null)
  // A value a newer server adds is left out, never shown raw.
  assert.deepEqual(
    parseWhatsappCapabilities({ ...CAPABILITIES, wake: ['on-demand', 'later'] })?.wake,
    ['on-demand'],
  )
})

test('how long messages are kept is read as picked unless the server says it was not', async () => {
  const { request, seen } = server({ area: true, transcription: true })
  const number = await runWhatsapp(request, 'team1', 'bot1', { kind: 'number' })
  const unset = { ...NUMBER, settings: { ...NUMBER.settings, retentionChosen: false } }

  assert.equal(number.settings.retentionDays, 30)
  assert.equal(number.settings.retentionChosen, true)
  assert.equal(parseWhatsappNumber(unset).settings.retentionChosen, false)
  assert.deepEqual(
    parseWhatsappCapabilities({ ...CAPABILITIES, inbox: undefined })?.retentionDays,
    [],
  )
  // Only the days go to the server, which refuses a field it does not know.
  await runWhatsapp(request, 'team1', 'bot1', {
    kind: 'settings',
    settings: { retentionDays: 7, retentionChosen: true },
  })
  assert.deepEqual(seen.at(-1)?.body, { retentionDays: 7 })
})

test('a server before turnRefusal shows no refusal', async () => {
  const { request } = server({ area: true, transcription: true })
  const number = await runWhatsapp(request, 'team1', 'bot1', { kind: 'number' })

  assert.equal(number.turnRefusal, null)
  assert.equal(number.maskedNumber, '+55 •• ••••-••50')
  assert.equal(number.state, 'connected')
})

const refusalOf = async (refusal: unknown) =>
  (
    await runWhatsapp(server({ area: true, transcription: true, refusal }).request, 't', 'b', {
      kind: 'number',
    })
  ).turnRefusal

test('a server with turnRefusal names the reason, null or unknown ones included', async () => {
  const at = '2026-12-05T10:00:00.000Z'

  assert.deepEqual(await refusalOf({ reason: 'runtime_outdated', at }), {
    reason: 'runtime_outdated',
    at,
  })
  assert.deepEqual(await refusalOf({ reason: 'runtime_new_thing', at }), { reason: 'unknown', at })
  assert.equal(await refusalOf(null), null)
  assert.equal(await refusalOf({ reason: 'runtime_device' }), null)
})

test('transcription is offered only when announced; `{}` or an unknown version is no offer', async () => {
  const without = server({ area: true, transcription: false })

  assert.equal((await readWhatsappCapabilities(without.request))?.transcription, null)
  assert.equal(parseTranscriptionCapabilities({}), null)
  assert.equal(
    parseTranscriptionCapabilities({
      transcription: { ...TRANSCRIPTION_OFFER.transcription, version: 2 },
    }),
    null,
  )
  assert.deepEqual(
    parseTranscriptionCapabilities({
      transcription: { ...TRANSCRIPTION_OFFER.transcription, contacts: ['marked', 'later'] },
    })?.contacts,
    ['marked'],
  )
})

test('a server without transcription answers 404 on the bot; one with it reads ready and pending', async () => {
  const without = server({ area: true, transcription: false })

  assert.equal(await runWhatsapp(without.request, 't', 'b', { kind: 'transcription' }), null)
  const withIt = server({ area: true, transcription: true, pending: true })

  assert.deepEqual(await runWhatsapp(withIt.request, 't', 'b', { kind: 'transcription' }), {
    audio: true,
    video: false,
    contacts: 'marked',
    ready: true,
    pending: false,
  })
  const saved = await runWhatsapp(withIt.request, 't', 'b', {
    kind: 'setTranscription',
    change: { video: true, contacts: 'all' },
  })

  assert.equal(saved.pending, true)
  assert.deepEqual(withIt.seen.at(-1), {
    method: 'PUT',
    path: '/mexerica-whatsapp/t/bots/b/transcription',
    body: { video: true, contacts: 'all' },
  })
  const odd = { contacts: 'everyone' } as unknown as TranscriptionChange

  await assert.rejects(
    runWhatsapp(withIt.request, 't', 'b', { kind: 'setTranscription', change: odd }),
  )
  await assert.rejects(
    runWhatsapp(withIt.request, 't', 'b', { kind: 'setTranscription', change: {} }),
  )
})

const refuse403: WhatsappRequest = () => Promise.reject(new HttpError(403))

test('other refusals of the transcription route are not read as a missing route', async () => {
  await assert.rejects(runWhatsapp(refuse403, 't', 'b', { kind: 'transcription' }))
})

test('content left on the bot computer is told apart; an older server never says it', () => {
  assert.equal(parseDisconnect({ result: 'stopped', contentLeft: true }), 'content-left')
  assert.equal(parseDisconnect({ result: 'stopped' }), 'stopped')
  assert.equal(parseDisconnect({ result: 'unlinked' }), 'unlinked')
  assert.equal(parseDisconnect({}), 'stopped')
})

test('changes go to the routes the server has, with only known fields', async () => {
  const { request, seen } = server({ area: true, transcription: true })

  await runWhatsapp(request, 't', 'b', { kind: 'acceptRisk', version: 1 })
  await runWhatsapp(request, 't', 'b', {
    kind: 'settings',
    settings: { wake: 'interval', intervalMinutes: 30 },
  })
  await runWhatsapp(request, 't', 'b', { kind: 'pair' })
  assert.deepEqual(
    await runWhatsapp(request, 't', 'b', { kind: 'pairCode', phone: '5511999990000' }),
    {
      code: 'ABCD1234',
    },
  )
  const off = await runWhatsapp(request, 't', 'b', { kind: 'disconnect', local: true })

  assert.equal(off.result, 'forgotten')
  assert.equal(off.number.state, 'off')
  assert.deepEqual(
    seen.map(({ method, path, body }) => [method, path, body]),
    [
      ['POST', '/mexerica-whatsapp/t/bots/b/risk', { version: 1 }],
      ['PATCH', '/mexerica-whatsapp/t/bots/b/settings', { wake: 'interval', intervalMinutes: 30 }],
      ['POST', '/mexerica-whatsapp/t/bots/b/pair', undefined],
      ['POST', '/mexerica-whatsapp/t/bots/b/pair/code', { phone: '5511999990000' }],
      ['DELETE', '/mexerica-whatsapp/t/bots/b?local=true', undefined],
    ],
  )
  await assert.rejects(runWhatsapp(request, 't', 'b', { kind: 'pairCode', phone: '+55 11' }))
  await assert.rejects(runWhatsapp(request, '../x', 'b', { kind: 'number' }))
})

test('the pairing stream is read across chunks, CRLF split between them, pings skipped', () => {
  const events: PairingEvent[] = []
  const read = pairingStreamReader((event) => events.push(event))

  read('event: ping\ndata: {}\n\nevent: qr\ndata: {"type":"qr","generation":1,')
  read(
    '"qr":"2@abc"}\n\nevent: state\ndata: {"state":"connected","maskedNumber":"+55 •• ••••-••50"}\n\n',
  )
  read('event: closed\r\ndata: {"reason":"access"}\r')
  read('\n\r\n')
  assert.deepEqual(events, [
    { type: 'qr', qr: '2@abc' },
    { type: 'state', state: 'connected', maskedNumber: '+55 •• ••••-••50' },
    { type: 'closed' },
  ])
})

test('an unknown number state stays unknown and keeps defaults out', () => {
  const number = parseWhatsappNumber({ state: 'paused', settings: { wake: 'sometimes' } })

  assert.equal(number.state, 'unknown')
  assert.equal(number.settings.wake, undefined)
  assert.equal(number.riskAccepted, false)
})

test('hostReady is kept only when the server sends it as a boolean', () => {
  assert.equal(parseWhatsappNumber({ state: 'off', hostReady: false }).hostReady, false)
  assert.equal(parseWhatsappNumber({ state: 'off', hostReady: true }).hostReady, true)
  assert.equal('hostReady' in parseWhatsappNumber({ state: 'off' }), false)
  assert.equal('hostReady' in parseWhatsappNumber({ state: 'off', hostReady: 'no' }), false)
})

test('draft review sends only the accepted text and revision to a fixed path', async () => {
  const id = 'a'.repeat(24)
  const seen: unknown[] = []
  const request: WhatsappRequest = async (method, path, body) => {
    seen.push({ method, path, body })

    return { status: 'sent' }
  }
  const edit = {
    kind: 'sendDraft' as const,
    id,
    revision: 3,
    text: '  approved  ',
    contactId: 'other',
  }

  assert.equal(await runWhatsapp(request, 'team', 'bot', edit), 'sent')
  assert.deepEqual(seen, [
    {
      method: 'POST',
      path: '/mexerica-whatsapp/team/bots/bot/drafts/' + id + '/send',
      body: { revision: 3, text: edit.text },
    },
  ])
  for (const change of [
    { id: '../send' },
    { revision: 0 },
    { text: '  ' },
    { text: 'a'.repeat(4097) },
  ])
    await assert.rejects(runWhatsapp(request, 'team', 'bot', { ...edit, ...change }))
  assert.equal(seen.length, 1)
  const older = async () => {
    throw Object.assign(new Error('Not found'), { status: 404 })
  }

  assert.deepEqual(await runWhatsapp(older, 'team', 'bot', { kind: 'drafts', contactId: id }), [])
  assert.equal(await runWhatsapp(async () => ({}), 'team', 'bot', edit), 'delivery_unknown')
})
