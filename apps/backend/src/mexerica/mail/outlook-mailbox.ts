// Outlook through the connection the person already made: the same mailbox operations, asked of Microsoft's API.
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import { shownBody } from './message-fetch'
import { bytesOf, clean, fileOf, filesThatFit, isFile } from './message-view'
import { SAME_NAME } from './outlook-connection'
import {
  SUMMARY,
  hasBytes,
  outlookId,
  outlookPeople,
  outlookSummary,
  partOf,
} from './outlook-message'
import { cursorOf, outlookSearch, placeAfter } from './outlook-search'
import { isRecord } from './plugin-connection'

import type { OutlookRow } from './accounts'
import type { MailboxOf } from './by-provider'
import type { FolderRole, MailFolder, MessageAction } from './contract'
import type { OutlookConnection } from './outlook-connection'
import type { OutlookFile, OutlookMessage } from './outlook-message'
import type { MailRun } from './plugin'

const PAGE = 25
/** When part of the search is checked here, more is asked for at once, and only so many times. */
const CHECKED = { page: 100, times: 3 }
/** Microsoft takes this many requests in one. */
const TOGETHER = 20
const TEXT_CHARS = 1024 * 1024
const INLINE = { count: 20, bytes: 1024 * 1024 }
const SYSTEM: { path: string; name: string; role: FolderRole }[] = [
  { path: 'inbox', name: 'Inbox', role: 'inbox' },
  { path: 'sentitems', name: 'Sent', role: 'sent' },
  { path: 'drafts', name: 'Drafts', role: 'drafts' },
  { path: 'archive', name: 'Archive', role: 'archive' },
  { path: 'junkemail', name: 'Junk', role: 'junk' },
  { path: 'deleteditems', name: 'Trash', role: 'trash' },
]
const FOLDER = 'id,displayName,unreadItemCount'
const CHANGES: Record<MessageAction, { method: 'PATCH' | 'POST'; path: string; body: unknown }> = {
  read: { method: 'PATCH', path: '', body: { isRead: true } },
  unread: { method: 'PATCH', path: '', body: { isRead: false } },
  star: { method: 'PATCH', path: '', body: { flag: { flagStatus: 'flagged' } } },
  unstar: { method: 'PATCH', path: '', body: { flag: { flagStatus: 'notFlagged' } } },
  archive: { method: 'POST', path: '/move', body: { destinationId: 'archive' } },
  trash: { method: 'POST', path: '/move', body: { destinationId: 'deleteditems' } },
}

type Folder = { id?: string; displayName?: string; unreadItemCount?: number }
type Step = { method: string; url: string; body?: unknown }

const listOf = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])

export function createOutlookMailbox({ ask }: OutlookConnection): MailboxOf<OutlookRow> {
  const together = async (row: OutlookRow, run: MailRun, steps: Step[], inOrder: boolean) => {
    const { responses } = await ask(row, run, {
      method: 'POST',
      path: '/$batch',
      body: {
        requests: steps.map((step, index) => ({
          id: String(index),
          ...step,
          headers: { ...SAME_NAME, ...(step.body ? { 'Content-Type': 'application/json' } : {}) },
          ...(inOrder && index ? { dependsOn: [String(index - 1)] } : {}),
        })),
      },
    })
    const answers = listOf(responses)

    return steps.map((_, index) => {
      const answer = answers.find(({ id }) => id === String(index))

      return {
        status: typeof answer?.status === 'number' ? answer.status : 0,
        body: isRecord(answer?.body) ? answer.body : {},
      }
    })
  }

  const one = async (row: OutlookRow, run: MailRun, id: string, $select: string) => {
    const path = `/me/messages/${outlookId(id)}`
    const found = await ask(row, run, { method: 'GET', path, query: { $select } })

    if (typeof found.id !== 'string') throw mailErrors.notFound()

    return found as OutlookMessage
  }

  /** What is attached, without its content. */
  const filesOf = async (row: OutlookRow, run: MailRun, id: string) => {
    const { value } = await ask(row, run, {
      method: 'GET',
      path: `/me/messages/${outlookId(id)}/attachments`,
      query: { $select: 'id,name,contentType,size,isInline' },
    })

    return listOf(value).filter((file) => typeof file.id === 'string') as OutlookFile[]
  }

  const wholeFile = async (row: OutlookRow, run: MailRun, id: string, fileId: string) => {
    const path = `/me/messages/${outlookId(id)}/attachments/${outlookId(fileId)}`
    const file = (await ask(row, run, { method: 'GET', path })) as OutlookFile

    if (typeof file.contentBytes !== 'string') throw mailErrors.outlookUnreachable()

    return { file, bytes: Buffer.from(file.contentBytes, 'base64') }
  }

  /** The images shown inside the message; only the whole file says by which name. */
  const inlineOf = async (row: OutlookRow, run: MailRun, id: string, files: OutlookFile[]) => {
    const wanted = files
      .filter((file) => file.isInline && hasBytes(file) && (file.size ?? 0) <= INLINE.bytes * 1.5)
      .slice(0, INLINE.count)
    const found = []

    for (const { id: fileId } of wanted) found.push(await wholeFile(row, run, id, fileId))

    return found
  }

  return {
    async folders(row, run): Promise<MailFolder[]> {
      const answers = await together(
        row,
        run,
        [
          ...SYSTEM.map(({ path }) => ({
            method: 'GET',
            url: `/me/mailFolders/${path}?$select=${FOLDER}`,
          })),
          {
            method: 'GET',
            url: `/me/mailFolders?$top=100&$select=${FOLDER}&$expand=childFolders($select=${FOLDER})`,
          },
        ],
        false,
      )
      const all = answers.at(-1)!

      if (all.status !== 200 || answers[0]!.status !== 200) throw mailErrors.outlookUnreachable()
      const known = new Set(answers.slice(0, -1).map(({ body }) => body.id))
      const own = listOf(all.body.value).flatMap((folder) => [
        folder,
        ...listOf(folder.childFolders),
      ]) as Folder[]

      return [
        // An account may have no archive yet.
        ...SYSTEM.flatMap(({ path, name, role }, index) => {
          const { status, body } = answers[index]!

          return status === 200
            ? [{ path, name, role, unread: Number(body.unreadItemCount) || 0 }]
            : []
        }),
        ...own.flatMap(({ id, displayName, unreadItemCount }) =>
          id && !known.has(id)
            ? [
                {
                  path: id,
                  name: clean(displayName, 200),
                  role: 'other' as const,
                  unread: Number(unreadItemCount) || 0,
                },
              ]
            : [],
        ),
      ]
    },

    async page(row, run, { folder, q, cursor }) {
      const { query, keep } = outlookSearch(q)
      // What an app asks for before it knows the folders.
      const path = `/me/mailFolders/${outlookId(folder === 'INBOX' ? 'inbox' : folder)}/messages`
      const messages: OutlookMessage[] = []
      let next = cursor ?? null

      for (let time = 0; time < (keep ? CHECKED.times : 1); time++) {
        const answer = await ask(row, run, {
          method: 'GET',
          path,
          query: {
            ...query,
            $select: SUMMARY,
            $top: String(keep ? CHECKED.page : PAGE),
            ...placeAfter(next ?? undefined),
          },
        })
        const found = listOf(answer.value).filter(
          ({ id }) => typeof id === 'string',
        ) as OutlookMessage[]

        messages.push(...(keep ? found.filter(keep) : found))
        next = cursorOf(answer['@odata.nextLink'])
        if (!next || messages.length) break
      }

      return { messages: messages.map((message) => outlookSummary(row, message)), nextCursor: next }
    },

    async message(row, run, id, images) {
      const [message, files] = await Promise.all([
        one(row, run, id, `${SUMMARY},ccRecipients,replyTo,body`),
        filesOf(row, run, id),
      ])
      const { contentType, content = '' } = message.body ?? {}
      const rich = contentType?.toLowerCase() === 'html'
      const shows = rich && /\bcid:/iu.test(content)
      const inline = shows ? await inlineOf(row, run, id, files) : []
      const body = { text: content.slice(0, TEXT_CHARS), over: content.length > TEXT_CHARS }

      return {
        ...outlookSummary(row, message),
        cc: outlookPeople(message.ccRecipients),
        replyTo: outlookPeople(message.replyTo),
        ...(await shownBody(
          rich ? { rich: body } : { plain: body },
          inline.map(({ file }) => partOf(file)),
          async (part, max) => {
            const { bytes } = inline.find(({ file }) => file.id === part)!

            return { bytes: bytes.subarray(0, max), over: bytes.length > max }
          },
          images,
        )),
        attachments: files.map(partOf).filter(isFile).map(fileOf),
      }
    },

    async attachment(row, run, id, attachmentId) {
      const file = (await filesOf(row, run, id)).find((each) => each.id === attachmentId)

      if (!file) throw mailErrors.notFound()
      const part = partOf(file)

      if (!isFile(part)) throw mailErrors.notFound()
      if (!hasBytes(file)) throw mailErrors.fileElsewhere()
      if (bytesOf(part) > LIMITS.downloadBytes) throw mailErrors.tooLarge()
      const { bytes } = await wholeFile(row, run, id, attachmentId)

      if (bytes.length > LIMITS.downloadBytes) throw mailErrors.tooLarge()

      return { file: fileOf(part), bytes }
    },

    async files(row, run, id) {
      const files = await filesOf(row, run, id)

      return filesThatFit(files.map(partOf), async (part, max) => {
        if (!hasBytes(files.find((file) => file.id === part.part)!))
          return { bytes: Buffer.alloc(0), over: true }
        const { bytes } = await wholeFile(row, run, id, part.part!)

        return { bytes, over: bytes.length > max }
      })
    },

    async original(row, run, id) {
      const message = await one(row, run, id, 'id,internetMessageId,internetMessageHeaders')
      const ids = (text: string | undefined) => text?.match(/<[^<>\s]{1,900}>/gu) ?? []
      const references = message.internetMessageHeaders?.find(
        ({ name }) => name?.toLowerCase() === 'references',
      )?.value

      return {
        messageId: ids(message.internetMessageId)[0],
        references: ids(references).slice(-20),
      }
    },

    // Outlook keeps the copy by itself and marks nothing for a message sent like this.
    keepSent: async () => true,
    markAnswered: async () => {},

    async act(row, run, ids, action) {
      const { method, path, body } = CHANGES[action]
      const steps = ids.map((id) => ({
        method,
        url: `/me/messages/${outlookId(id)}${path}`,
        body,
      }))

      for (let from = 0; from < steps.length; from += TOGETHER) {
        await run.guard()
        const answers = await together(row, run, steps.slice(from, from + TOGETHER), true)
        const failed = answers.find(({ status }) => status < 200 || status >= 300)

        if (failed?.status === 404) throw mailErrors.notFound()
        if (failed?.status === 429) throw mailErrors.busy()
        if (failed) throw mailErrors.outlookUnreachable()
      }
    },
  }
}
