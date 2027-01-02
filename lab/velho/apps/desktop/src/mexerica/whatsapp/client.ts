import { draftRequest } from './drafts.ts'
import type { DraftOp, Decision, Draft } from './drafts.ts'
import { CONTACT_ID, CONTACTS_CURSOR, parseContact, parseContactsPage } from './contacts.ts'
import {
  botPath,
  parseDisconnect,
  parsePairingEvent,
  parseTranscription,
  parseTranscriptionCapabilities,
  parseWhatsappCapabilities,
  parseWhatsappNumber,
  TRANSCRIPTION_CONTACTS,
} from './contract.ts'
import { parseMessagesPage } from './messages.ts'

import type { ContactsPage, WhatsappContact } from './contacts.ts'
import type {
  BotTranscription,
  DisconnectResult,
  PairingEvent,
  TranscriptionContacts,
  WhatsappCapabilities,
  WhatsappNumber,
  WhatsappSettings,
} from './contract.ts'
import type { MessagesPage } from './messages.ts'

/** A signed-in JSON request to the server; it throws on any refusal or lost connection. */
export type WhatsappRequest = (method: string, path: string, body?: unknown) => Promise<unknown>

/** A change the renderer asks for, sent over IPC and checked again here. */
export type WhatsappOp =
  | DraftOp
  | { kind: 'number' }
  | { kind: 'acceptRisk'; version: number }
  | { kind: 'settings'; settings: Partial<WhatsappSettings> }
  | { kind: 'pair' }
  | { kind: 'pairCode'; phone: string }
  | { kind: 'disconnect'; local: boolean }
  | { kind: 'transcription' }
  | { kind: 'setTranscription'; change: TranscriptionChange }
  | { kind: 'contacts'; cursor?: string }
  | { kind: 'markContact'; contactId: string; marked: boolean }
  | { kind: 'messages'; contactId: string; cursor?: string }
  | { kind: 'readContact'; contactId: string }
  | { kind: 'picture'; contactId: string }

export type TranscriptionChange = {
  audio?: boolean
  video?: boolean
  contacts?: TranscriptionContacts
}

type Results = {
  drafts: Draft[]
  reviewDraft: Decision
  sendDraft: Decision
  discardDraft: Decision
  number: WhatsappNumber
  acceptRisk: WhatsappNumber
  settings: WhatsappNumber
  pair: WhatsappNumber
  pairCode: { code: string }
  disconnect: { number: WhatsappNumber; result: DisconnectResult }
  transcription: BotTranscription | null
  setTranscription: BotTranscription
  contacts: ContactsPage | null
  markContact: WhatsappContact
  messages: MessagesPage | null
  readContact: WhatsappContact
  picture: string | null
}

export type WhatsappResult<K extends WhatsappOp['kind'] = WhatsappOp['kind']> = Results[K]

const PHONE = /^\d{8,15}$/u

export const offer = (request: WhatsappRequest, path: string) =>
  request('GET', path).catch(() => null)

/** Null when the server answers 404; any other failure is thrown on. */
export const nullOn404 = <T>(answer: Promise<T>): Promise<T | null> =>
  answer.catch((error: unknown) => {
    if ((error as { status?: unknown } | null)?.status === 404) return null
    throw error
  })

/**
 * What the server offers; an old server (404), the area off or any failure hides the screen.
 * Transcription is announced on its own: without it the screen shows no transcription block.
 */
export async function readWhatsappCapabilities(
  request: WhatsappRequest,
): Promise<WhatsappCapabilities | null> {
  const [whatsapp, transcription] = await Promise.all([
    offer(request, '/mexerica-whatsapp/capabilities'),
    offer(request, '/agent/mexerica-transcription/capabilities'),
  ])

  return parseWhatsappCapabilities(whatsapp, parseTranscriptionCapabilities(transcription))
}

function transcriptionBody(change: TranscriptionChange) {
  const body: TranscriptionChange = {}

  for (const media of ['audio', 'video'] as const)
    if (typeof change[media] === 'boolean') body[media] = change[media]
  if (change.contacts !== undefined) {
    if (!TRANSCRIPTION_CONTACTS.includes(change.contacts)) throw new Error('Invalid contacts')
    body.contacts = change.contacts
  }
  if (!Object.keys(body).length) throw new Error('Invalid transcription change')

  return body
}

function settingsBody(settings: Partial<WhatsappSettings>) {
  const body: Partial<WhatsappSettings> = {}

  for (const name of [
    'wake',
    'intervalMinutes',
    'power',
    'sendMode',
    'botReadsHistory',
    'retentionDays',
  ] as const)
    if (settings[name] !== undefined) Object.assign(body, { [name]: settings[name] })

  return body
}

export async function runWhatsapp<Op extends WhatsappOp>(
  request: WhatsappRequest,
  teamId: string,
  botId: string,
  op: Op,
): Promise<WhatsappResult<Op['kind']>> {
  return (await run(request, teamId, botId, op)) as WhatsappResult<Op['kind']>
}

async function pairingCode(request: WhatsappRequest, path: string, phone: string) {
  if (!PHONE.test(phone)) throw new Error('Invalid phone')
  const answer = (await request('POST', path, { phone })) as { code?: unknown } | null

  if (typeof answer?.code !== 'string' || answer.code.length > 20) throw new Error('No code')

  return { code: answer.code }
}

async function transcriptionRoute(
  request: WhatsappRequest,
  path: string,
  op: Extract<WhatsappOp, { kind: 'transcription' | 'setTranscription' }>,
): Promise<BotTranscription | null> {
  if (op.kind === 'setTranscription')
    return parseTranscription(await request('PUT', path, transcriptionBody(op.change)))

  // A server without transcription answers 404: the switches stay hidden.
  return nullOn404(request('GET', path).then(parseTranscription))
}

async function contacts(
  request: WhatsappRequest,
  path: string,
  op: Extract<WhatsappOp, { kind: 'contacts' | 'markContact' | 'readContact' }>,
): Promise<ContactsPage | WhatsappContact | null> {
  if (op.kind === 'markContact' || op.kind === 'readContact') {
    if (!CONTACT_ID.test(op.contactId)) throw new Error('Invalid contact change')
    if (op.kind === 'markContact' && typeof op.marked !== 'boolean')
      throw new Error('Invalid contact change')
    const change = op.kind === 'markContact' ? { marked: op.marked } : { read: true }
    const contact = parseContact(await request('PATCH', `${path}/${op.contactId}`, change))

    if (!contact) throw new Error('Invalid contact')

    return contact
  }
  if (op.cursor !== undefined && !CONTACTS_CURSOR.test(op.cursor)) throw new Error('Invalid page')
  // A server before the contact routes answers 404: the list stays hidden.
  const query = op.cursor ? `?cursor=${op.cursor}` : ''

  return nullOn404(request('GET', `${path}${query}`).then(parseContactsPage))
}

/** One page of a conversation, newest first; null when the contact is gone (404). */
async function messages(
  request: WhatsappRequest,
  path: string,
  op: Extract<WhatsappOp, { kind: 'messages' }>,
): Promise<MessagesPage | null> {
  if (!CONTACT_ID.test(op.contactId)) throw new Error('Invalid contact')
  if (op.cursor !== undefined && !CONTACTS_CURSOR.test(op.cursor)) throw new Error('Invalid page')
  const query = op.cursor ? `?cursor=${op.cursor}` : ''

  return nullOn404(
    request('GET', `${path}/${op.contactId}/messages${query}`).then((page) =>
      parseMessagesPage(page, CONTACTS_CURSOR),
    ),
  )
}

const PICTURE = /^[A-Za-z0-9+/]+={0,2}$/u

/** A contact's profile picture as a data URL; null when it has none or is gone (404). */
async function picture(
  request: WhatsappRequest,
  path: string,
  contactId: string,
): Promise<string | null> {
  if (!CONTACT_ID.test(contactId)) throw new Error('Invalid contact')
  const answer = await nullOn404(request('GET', `${path}/${contactId}/picture`))
  const image = (answer as { image?: unknown } | null)?.image

  return typeof image === 'string' && image.length <= 400_000 && PICTURE.test(image)
    ? `data:image/jpeg;base64,${image}`
    : null
}

async function run(
  request: WhatsappRequest,
  teamId: string,
  botId: string,
  op: WhatsappOp,
): Promise<WhatsappResult> {
  const path = (rest = '') => botPath(teamId, botId, rest)

  switch (op.kind) {
    case 'drafts':
    case 'reviewDraft':
    case 'sendDraft':
    case 'discardDraft':
      return draftRequest(request, path(), op)
    case 'number':
      return parseWhatsappNumber(await request('GET', path()))
    case 'acceptRisk':
      return parseWhatsappNumber(await request('POST', path('/risk'), { version: op.version }))
    case 'settings':
      return parseWhatsappNumber(
        await request('PATCH', path('/settings'), settingsBody(op.settings)),
      )
    case 'pair':
      return parseWhatsappNumber(await request('POST', path('/pair')))
    case 'pairCode':
      return pairingCode(request, path('/pair/code'), op.phone)
    case 'disconnect': {
      const answer = await request('DELETE', path(op.local ? '?local=true' : ''))

      return { number: parseWhatsappNumber(answer), result: parseDisconnect(answer) }
    }
    case 'transcription':
    case 'setTranscription':
      return transcriptionRoute(request, path('/transcription'), op)
    case 'contacts':
    case 'markContact':
    case 'readContact':
      return contacts(request, path('/contacts'), op)
    case 'messages':
      return messages(request, path('/contacts'), op)
    case 'picture':
      return picture(request, path('/contacts'), op.contactId)
    default:
      throw new Error('Unknown WhatsApp change')
  }
}

/**
 * Splits a server-sent stream into events. Fed each chunk as it arrives; returns the events whole
 * so far and keeps the rest for the next chunk.
 */
export function pairingStreamReader(emit: (event: PairingEvent) => void) {
  let buffer = ''

  return (chunk: string) => {
    buffer = (buffer + chunk).replaceAll('\r\n', '\n')
    for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, end).split('\n')

      buffer = buffer.slice(end + 2)
      const field = (name: string) =>
        block
          .filter((line) => line.startsWith(`${name}:`))
          .map((line) => line.slice(name.length + 1).replace(/^ /u, ''))
          .join('\n')
      const event = parsePairingEvent(field('event') || 'message', field('data'))

      if (event) emit(event)
    }
  }
}
