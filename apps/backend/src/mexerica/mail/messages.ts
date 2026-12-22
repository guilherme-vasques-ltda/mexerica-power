// Reading a mailbox: folders, pages, search, one message, its attachments, and what the person marks.
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import { cleanHtml, textOfHtml } from './html'
import { CONTENT_BYTES } from './imap-pool'
import { canMoveOnly, inFolder, inlineImages, read } from './message-fetch'
import {
  bytesOf,
  clean,
  fileOf,
  filesThatFit,
  isFile,
  isText,
  numberOf,
  partsOf,
  people,
  placeOf,
  searchOf,
  summaryOf,
} from './message-view'

import type { ImapRow } from './accounts'
import type {
  FolderRole,
  MailAttachment,
  MailFolder,
  Message,
  MessageAction,
  MessagePage,
} from './contract'
import type { ReplySource } from './drafts'
import type { ImapPool } from './imap-pool'
import type { ForwardedFiles, Place } from './message-view'
import type { MailRun } from './plugin'
import type { ImapFlow, ListResponse } from 'imapflow'

const TEXT_BYTES = 1024 * 1024
const ROLES: Record<string, FolderRole> = {
  '\\Inbox': 'inbox',
  '\\Sent': 'sent',
  '\\Drafts': 'drafts',
  '\\Archive': 'archive',
  '\\Trash': 'trash',
  '\\Junk': 'junk',
}
const FLAGS = {
  read: ['add', '\\Seen'],
  unread: ['remove', '\\Seen'],
  star: ['add', '\\Flagged'],
  unstar: ['remove', '\\Flagged'],
} as const
const SUMMARY = {
  uid: true,
  envelope: true,
  flags: true,
  bodyStructure: true,
  internalDate: true,
} as const

const withRole = (folders: ListResponse[], role: FolderRole) =>
  folders.find((folder) => ROLES[folder.specialUse ?? ''] === role)

/** Gmail has no archive folder: a message out of the inbox is in "All mail". */
const archiveOf = (folders: ListResponse[]) =>
  withRole(folders, 'archive') ?? folders.find((folder) => folder.specialUse === '\\All')

export function createMailbox(pool: ImapPool) {
  const open = async (client: ImapFlow, place: Place, headers: string[] = []) => {
    const item = await client.fetchOne(
      String(place.uid),
      { ...SUMMARY, ...(headers.length ? { headers } : {}) },
      { uid: true },
    )

    if (!item) throw mailErrors.notFound()

    return item
  }
  const at = <T>(
    row: ImapRow,
    { signal }: MailRun,
    id: string,
    work: (client: ImapFlow, place: Place) => Promise<T>,
  ) => {
    const place = placeOf(id)

    return pool.use(
      row,
      signal,
      (client) =>
        inFolder(client, place.folder, async (validity) => {
          if (validity !== place.validity) throw mailErrors.notFound()

          return work(client, place)
        }),
      CONTENT_BYTES,
    )
  }

  return {
    folders: (row: ImapRow, { signal }: MailRun): Promise<MailFolder[]> =>
      pool.use(row, signal, async (client) => {
        const folders = await client.list({ statusQuery: { unseen: true } })
        const archive = archiveOf(folders)

        return folders
          .filter((folder) => !folder.flags.has('\\Noselect') && !folder.flags.has('\\NonExistent'))
          .map((folder) => ({
            path: folder.path,
            name: clean(folder.name, 200),
            role:
              folder === archive
                ? ('archive' as const)
                : folder.path.toUpperCase() === 'INBOX'
                  ? ('inbox' as const)
                  : (ROLES[folder.specialUse ?? ''] ?? 'other'),
            unread: folder.status?.unseen ?? 0,
          }))
      }),

    page: (
      row: ImapRow,
      { signal }: MailRun,
      { folder, q, cursor }: { folder: string; q?: string; cursor?: string },
    ): Promise<MessagePage> =>
      pool.use(row, signal, (client) =>
        inFolder(client, folder, async (validity) => {
          const [from, before] = (cursor ?? '').split('.')

          // The mailbox was rebuilt since the page before: start over instead of mixing both.
          const limit = cursor && from === validity ? Number(before) || 1 : undefined
          const query = q?.trim() ? searchOf(q) : { all: true }

          if (limit !== undefined && limit <= 1) return { messages: [], nextCursor: null }
          const found = await client.search(
            { ...query, ...(limit ? { uid: `1:${limit - 1}` } : {}) },
            { uid: true },
          )
          const uids = (found || []).toSorted((a, b) => b - a)
          const shown = uids.slice(0, LIMITS.page)

          if (!shown.length) return { messages: [], nextCursor: null }
          const items = await client.fetchAll(shown.join(','), SUMMARY, { uid: true })

          return {
            messages: items
              .toSorted((a, b) => b.uid - a.uid)
              .map((item) => summaryOf(row, folder, validity, item)),
            nextCursor: uids.length > shown.length ? `${validity}.${shown.at(-1)}` : null,
          }
        }),
      ),

    message: (row: ImapRow, run: MailRun, id: string, images: boolean): Promise<Message> =>
      at(row, run, id, async (client, place) => {
        const item = await open(client, place)
        const parts = partsOf(item.bodyStructure)
        const [plain, rich] = ['text/plain', 'text/html'].map((type) =>
          parts.find((part) => isText(part, type)),
        )
        const text = plain && (await read(client, place.uid, numberOf(plain), TEXT_BYTES))
        const html = rich && (await read(client, place.uid, numberOf(rich), TEXT_BYTES))
        const source = html?.bytes.toString('utf8')
        const shown =
          source === undefined
            ? undefined
            : cleanHtml(source, {
                inline: await inlineImages(
                  (part, max) => read(client, place.uid, part, max),
                  parts,
                  source,
                ),
                images,
              })
        const words = text?.bytes.toString('utf8') ?? textOfHtml(shown?.html ?? '')

        return {
          ...summaryOf(row, place.folder, place.validity, item),
          cc: people(item.envelope?.cc),
          replyTo: people(item.envelope?.replyTo),
          text: words.slice(0, LIMITS.bodyChars),
          html: shown?.html ?? null,
          blockedImages: shown?.blockedImages ?? 0,
          truncated:
            !!text?.over || !!html?.over || !!shown?.truncated || words.length > LIMITS.bodyChars,
          attachments: parts.filter(isFile).map(fileOf),
        }
      }),

    attachment: (
      row: ImapRow,
      run: MailRun,
      id: string,
      attachmentId: string,
    ): Promise<{ file: MailAttachment; bytes: Buffer }> =>
      at(row, run, id, async (client, place) => {
        const item = await open(client, place)
        const part = partsOf(item.bodyStructure).find(
          (each) => isFile(each) && numberOf(each) === attachmentId,
        )

        if (!part) throw mailErrors.notFound()
        if (bytesOf(part) > LIMITS.downloadBytes) throw mailErrors.tooLarge()
        const { bytes, over } = await read(client, place.uid, attachmentId, LIMITS.downloadBytes)

        if (over) throw mailErrors.tooLarge()

        return { file: fileOf(part), bytes }
      }),

    /** The files that go along when the message is passed on. */
    files: (row: ImapRow, run: MailRun, id: string): Promise<ForwardedFiles> =>
      at(row, run, id, async (client, place) => {
        const item = await open(client, place)

        return filesThatFit(partsOf(item.bodyStructure), (part, max) =>
          read(client, place.uid, numberOf(part), max),
        )
      }),

    /** The headers a reply needs from the message it answers. */
    original: (row: ImapRow, run: MailRun, id: string): Promise<Omit<ReplySource, 'id'>> =>
      at(row, run, id, async (client, place) => {
        const item = await open(client, place, ['references'])
        const ids = (text: string | undefined) => text?.match(/<[^<>\s]{1,900}>/gu) ?? []

        return {
          messageId: ids(item.envelope?.messageId)[0],
          references: ids(item.headers?.toString('latin1')).slice(-20),
        }
      }),

    /** Keeps a copy of what was sent. Gmail does it by itself, and a second one would show twice. */
    keepSent: async (row: ImapRow, { signal }: MailRun, raw: Buffer): Promise<boolean> =>
      row.smtp.host === 'smtp.gmail.com' ||
      pool.use(row, signal, async (client) => {
        const sent = withRole(await client.list(), 'sent')

        return !!sent && !!(await client.append(sent.path, raw, ['\\Seen']))
      }),

    markAnswered: async (row: ImapRow, { signal }: MailRun, id: string): Promise<void> => {
      const { folder, validity, uid } = placeOf(id)

      await pool.use(row, signal, (client) =>
        inFolder(
          client,
          folder,
          async (now) => {
            if (now === validity)
              await client.messageFlagsAdd(String(uid), ['\\Answered'], { uid: true })
          },
          false,
        ),
      )
    },

    act: async (
      row: ImapRow,
      { signal, guard }: MailRun,
      ids: string[],
      action: MessageAction,
    ): Promise<void> => {
      const byFolder = Map.groupBy(ids.map(placeOf), (place) => place.folder)

      await pool.use(row, signal, async (client) => {
        let target: string | undefined

        if (action === 'archive' || action === 'trash') {
          if (!canMoveOnly(client)) throw mailErrors.moveUnsupported()
          const folders = await client.list()
          const found = action === 'archive' ? archiveOf(folders) : withRole(folders, 'trash')

          target =
            found?.path ??
            (await client.mailboxCreate(action === 'archive' ? 'Archive' : 'Trash')).path
        }
        for (const [folder, places] of byFolder) {
          if (folder === target) continue
          await inFolder(
            client,
            folder,
            async (validity) => {
              if (places.some((place) => place.validity !== validity)) throw mailErrors.notFound()
              const uids = places.map((place) => place.uid).join(',')

              await guard()
              if (target) {
                if (!(await client.messageMove(uids, target, { uid: true })))
                  throw mailErrors.notMade()
              } else {
                const [change, flag] = FLAGS[action as keyof typeof FLAGS]
                const done =
                  change === 'add'
                    ? await client.messageFlagsAdd(uids, [flag], { uid: true })
                    : await client.messageFlagsRemove(uids, [flag], { uid: true })

                if (!done) throw mailErrors.notMade()
              }
            },
            false,
          )
        }
      })
    },
  }
}
