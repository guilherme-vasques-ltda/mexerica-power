// Gmail through the connection the person already made: the same mailbox operations, asked of Gmail's own API.
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import {
  flatParts,
  gmailSummary,
  headerOf,
  partNumber,
  peopleOf,
  structureOf,
  textOf,
} from './gmail-message'
import { cleanHtml, textOfHtml } from './html'
import { inlineImages } from './message-fetch'
import {
  bytesOf,
  clean,
  fileOf,
  filesThatFit,
  isFile,
  isText,
  numberOf,
  partsOf,
} from './message-view'
import { SEND_TIMEOUT_MS } from './smtp'

import type { GmailRow } from './accounts'
import type { MailboxOf } from './by-provider'
import type { FolderRole, MailFolder, MessageAction } from './contract'
import type { ReplySource } from './drafts'
import type { GmailConnection } from './gmail-connection'
import type { GmailMessage, GmailPart } from './gmail-message'
import type { MailRun } from './plugin'
import type { Sender } from './smtp'

/** Each message of a page is one more request, so a page here is shorter. */
const PAGE = 25
const AT_ONCE = 5
const TEXT_BYTES = 1024 * 1024
const ALL_MAIL = 'ALL_MAIL'
const SYSTEM: { id: string; name: string; role: FolderRole }[] = [
  { id: 'INBOX', name: 'Inbox', role: 'inbox' },
  { id: 'SENT', name: 'Sent', role: 'sent' },
  { id: 'DRAFT', name: 'Drafts', role: 'drafts' },
  { id: ALL_MAIL, name: 'All mail', role: 'archive' },
  { id: 'SPAM', name: 'Spam', role: 'junk' },
  { id: 'TRASH', name: 'Trash', role: 'trash' },
]
const CHANGES: Record<MessageAction, { addLabelIds?: string[]; removeLabelIds?: string[] }> = {
  read: { removeLabelIds: ['UNREAD'] },
  unread: { addLabelIds: ['UNREAD'] },
  star: { addLabelIds: ['STARRED'] },
  unstar: { removeLabelIds: ['STARRED'] },
  archive: { removeLabelIds: ['INBOX'] },
  trash: { addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] },
}
/** Names, sizes and headers of every part, four levels deep, and none of their content. */
const PART = 'partId,mimeType,filename,headers,body(attachmentId,size)'
const OUTLINE = `id,threadId,labelIds,internalDate,payload(${PART},parts(${PART},parts(${PART},parts(${PART}))))`

type Label = { id?: string; name?: string; type?: string; labelListVisibility?: string }

function gmailId(id: string): string {
  if (!/^[a-f0-9]{1,32}$/u.test(id)) throw mailErrors.notFound()

  return id
}

export function createGmailMailbox({ request, ask, verify }: GmailConnection) {
  const one = async (
    row: GmailRow,
    run: MailRun,
    id: string,
    fields?: string,
  ): Promise<GmailMessage> => {
    const query = { format: 'full', ...(fields ? { fields } : {}) }
    const found = await ask(row, run, { method: 'GET', path: `/messages/${gmailId(id)}`, query })

    if (typeof found.id !== 'string') throw mailErrors.notFound()

    return found as GmailMessage
  }

  /** The bytes of one part: inside the message when it is small, asked for when it is not. */
  const bytesOfPart = async (
    row: GmailRow,
    run: MailRun,
    id: string,
    part: GmailPart,
    max: number,
  ) => {
    let data = part.body?.data

    if (data === undefined && part.body?.attachmentId) {
      const path = `/messages/${gmailId(id)}/attachments/${encodeURIComponent(part.body.attachmentId)}`
      const answer = await ask(row, run, { method: 'GET', path })

      data = typeof answer.data === 'string' ? answer.data : undefined
      if (data === undefined) throw mailErrors.unreachable()
    }
    const bytes = Buffer.from(data ?? '', 'base64url')

    return { bytes: bytes.subarray(0, max), over: bytes.length > max }
  }

  const reader = (row: GmailRow, run: MailRun, { id, payload }: GmailMessage) => {
    const all = flatParts(payload)

    return (number: string, max: number) => {
      const part = all.find((each) => partNumber(each) === number)

      if (!part) throw mailErrors.notFound()

      return bytesOfPart(row, run, id, part, max)
    }
  }

  const mailbox: MailboxOf<GmailRow> = {
    async folders(row, run): Promise<MailFolder[]> {
      const [{ labels }, inbox] = await Promise.all([
        ask(row, run, { method: 'GET', path: '/labels' }),
        ask(row, run, { method: 'GET', path: '/labels/INBOX' }),
      ])
      const own = (Array.isArray(labels) ? (labels as Label[]) : []).filter(
        (label) => label.type === 'user' && label.labelListVisibility !== 'labelHide',
      )

      return [
        ...SYSTEM.map(({ id, name, role }) => ({
          path: id,
          name,
          role,
          unread: id === 'INBOX' ? Number(inbox.messagesUnread) || 0 : 0,
        })),
        ...own.flatMap(({ id, name }) =>
          id ? [{ path: id, name: clean(name, 200), role: 'other' as const, unread: 0 }] : [],
        ),
      ]
    },

    async page(row, run, { folder, q, cursor }) {
      const { messages, nextPageToken } = await ask(row, run, {
        method: 'GET',
        path: '/messages',
        query: {
          maxResults: String(PAGE),
          ...(folder === ALL_MAIL ? {} : { labelIds: folder, includeSpamTrash: 'true' }),
          ...(q?.trim() ? { q: q.trim() } : {}),
          ...(cursor ? { pageToken: cursor } : {}),
        },
      })
      const ids = (Array.isArray(messages) ? (messages as { id?: unknown }[]) : [])
        .slice(0, PAGE)
        .flatMap(({ id }) => (typeof id === 'string' ? [id] : []))
      const found: (GmailMessage | undefined)[] = []

      for (let from = 0; from < ids.length; from += AT_ONCE)
        found.push(
          ...(await Promise.all(
            ids.slice(from, from + AT_ONCE).map((id) =>
              one(row, run, id, OUTLINE).catch((error: unknown) => {
                // Deleted since the list was made.
                if ((error as { code?: string }).code === 'mail_not_found') return undefined
                throw error
              }),
            ),
          )),
        )

      return {
        messages: found.flatMap((message) => (message ? [gmailSummary(row, message)] : [])),
        nextCursor: typeof nextPageToken === 'string' && nextPageToken ? nextPageToken : null,
      }
    },

    async message(row, run, id, images) {
      const message = await one(row, run, id)
      const all = flatParts(message.payload)
      const parts = message.payload ? partsOf(structureOf(message.payload)) : []
      const read = reader(row, run, message)
      const body = async (type: string) => {
        const part = parts.find((each) => isText(each, type))

        if (!part) return
        const { bytes, over } = await read(numberOf(part), TEXT_BYTES)
        const source = all.find((each) => partNumber(each) === numberOf(part))

        return { text: textOf(source ?? {}, bytes), over }
      }
      const plain = await body('text/plain')
      const rich = await body('text/html')
      const shown =
        rich && cleanHtml(rich.text, { inline: await inlineImages(read, parts, rich.text), images })
      const words = plain?.text ?? textOfHtml(shown?.html ?? '')

      return {
        ...gmailSummary(row, message),
        cc: peopleOf(message.payload, 'cc'),
        replyTo: peopleOf(message.payload, 'reply-to'),
        text: words.slice(0, LIMITS.bodyChars),
        html: shown?.html ?? null,
        blockedImages: shown?.blockedImages ?? 0,
        truncated:
          !!plain?.over || !!rich?.over || !!shown?.truncated || words.length > LIMITS.bodyChars,
        attachments: parts.filter(isFile).map(fileOf),
      }
    },

    async attachment(row, run, id, attachmentId) {
      const { payload } = await one(row, run, id, OUTLINE)
      const part = flatParts(payload).find((each) => partNumber(each) === attachmentId)
      const file =
        payload &&
        partsOf(structureOf(payload)).find(
          (each) => isFile(each) && numberOf(each) === attachmentId,
        )

      if (!part || !file) throw mailErrors.notFound()
      if (bytesOf(file) > LIMITS.downloadBytes) throw mailErrors.tooLarge()
      // A small file travels inside the message, which the outline left out.
      const whole = part.body?.attachmentId
        ? part
        : flatParts((await one(row, run, id)).payload).find(
            (each) => partNumber(each) === attachmentId,
          )
      const { bytes, over } = await bytesOfPart(row, run, id, whole ?? {}, LIMITS.downloadBytes)

      if (over) throw mailErrors.tooLarge()

      return { file: fileOf(file), bytes }
    },

    async files(row, run, id) {
      const message = await one(row, run, id)
      const read = reader(row, run, message)

      return filesThatFit(
        message.payload ? partsOf(structureOf(message.payload)) : [],
        (part, max) => read(numberOf(part), max),
      )
    },

    async original(row, run, id): Promise<Omit<ReplySource, 'id'>> {
      const { payload, threadId } = await one(row, run, id, 'id,threadId,payload(headers)')
      const ids = (name: string) => headerOf(payload, name).match(/<[^<>\s]{1,900}>/gu) ?? []

      return {
        messageId: ids('message-id')[0],
        references: ids('references').slice(-20),
        ...(threadId ? { threadId } : {}),
      }
    },

    // Gmail keeps the copy by itself and has no mark for an answered message.
    keepSent: async () => true,
    markAnswered: async () => {},

    async act(row, run, ids, action) {
      const wanted = ids.map(gmailId)

      await run.guard()
      await ask(row, run, {
        method: 'POST',
        path: '/messages/batchModify',
        body: { ids: wanted, ...CHANGES[action] },
      })
    },
  }

  const sender: Sender<GmailRow> = {
    ready: verify,

    async send(row, raw, _to, signal, reply) {
      const answer = await request(
        row,
        { signal },
        {
          method: 'POST',
          path: '/messages/send',
          body: {
            raw: raw.toString('base64url'),
            ...(reply?.threadId ? { threadId: reply.threadId } : {}),
          },
        },
        'send',
        SEND_TIMEOUT_MS,
      ).catch((error: unknown) => error as Error)

      // Refused here, before anything left; any other failure may have come after Gmail took it.
      if (answer instanceof Error)
        return { state: 'code' in answer && isMailError(answer) ? 'refused' : 'uncertain' }
      const { status, refusal, data } = answer

      if (status !== null && status >= 200 && status < 300)
        return typeof (data as { id?: unknown } | null | undefined)?.id === 'string'
          ? { state: 'sent', rejected: [] }
          : { state: 'uncertain' }

      return { state: refusal >= 400 && refusal < 500 && refusal !== 408 ? 'refused' : 'uncertain' }
    },
  }

  return { mailbox, sender }
}

const isMailError = (error: Error & { code?: unknown }) =>
  typeof error.code === 'string' && error.code.startsWith('mail_')
