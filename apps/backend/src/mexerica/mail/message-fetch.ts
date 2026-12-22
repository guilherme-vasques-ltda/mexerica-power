// Opening a folder and reading the parts of a message, always up to a size.
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import { cleanHtml, inlineImageIds, textOfHtml } from './html'
import { bytesOf, numberOf } from './message-view'

import type { Message } from './contract'
import type { ImapFlow, MessageStructureObject } from 'imapflow'

const INLINE_IMAGE = { type: /^image\/(png|jpe?g|gif|webp)$/u, bytes: 1024 * 1024, count: 20 }

/** With neither, the only way out of a folder also removes every message marked as deleted in it. */
export const canMoveOnly = ({ capabilities }: ImapFlow) =>
  ['MOVE', 'UIDPLUS'].some((name) => capabilities.has(name))

/** Runs `work` with `folder` open. Read only unless asked, so looking never marks a message as read. */
export async function inFolder<T>(
  client: ImapFlow,
  folder: string,
  work: (validity: string) => Promise<T>,
  readOnly = true,
): Promise<T> {
  let lock

  try {
    lock = await client.getMailboxLock(folder, { readOnly })
  } catch (error) {
    if (!client.usable) throw error
    throw mailErrors.notFound()
  }
  try {
    if (!client.mailbox) throw mailErrors.notFound()

    return await work(String(client.mailbox.uidValidity))
  } finally {
    lock.release()
  }
}

export async function read(client: ImapFlow, uid: number, part: string, max: number) {
  const found = await client.download(String(uid), part, { uid: true, maxBytes: max + 1 })

  if (!found.content) throw mailErrors.notFound()
  const chunks: Buffer[] = []

  for await (const chunk of found.content) chunks.push(chunk as Buffer)
  const bytes = Buffer.concat(chunks)

  return { bytes: bytes.subarray(0, max), over: bytes.length > max }
}

type ReadPart = (part: string, max: number) => Promise<{ bytes: Buffer; over: boolean }>
type Body = { text: string; over: boolean }

async function inlineImages(read: ReadPart, parts: MessageStructureObject[], html: string) {
  const wanted = new Set(inlineImageIds(html))
  const inline = new Map<string, string>()

  for (const part of parts) {
    const id = part.id?.replace(/^<|>$/gu, '')

    if (!id || !wanted.has(id) || inline.size >= INLINE_IMAGE.count) continue
    if (!INLINE_IMAGE.type.test(part.type) || bytesOf(part) > INLINE_IMAGE.bytes) continue
    const { bytes, over } = await read(numberOf(part), INLINE_IMAGE.bytes)

    if (!over) inline.set(id, `data:${part.type};base64,${bytes.toString('base64')}`)
  }

  return inline
}

/** What a message says, from the plain text and the HTML it brings, either of which may be missing. */
export async function shownBody(
  { plain, rich }: { plain?: Body; rich?: Body },
  parts: MessageStructureObject[],
  read: ReadPart,
  images: boolean,
): Promise<Pick<Message, 'text' | 'html' | 'blockedImages' | 'truncated'>> {
  const shown =
    rich && cleanHtml(rich.text, { inline: await inlineImages(read, parts, rich.text), images })
  const words = plain?.text ?? textOfHtml(shown?.html ?? '')

  return {
    text: words.slice(0, LIMITS.bodyChars),
    html: shown?.html ?? null,
    blockedImages: shown?.blockedImages ?? 0,
    truncated:
      !!plain?.over || !!rich?.over || !!shown?.truncated || words.length > LIMITS.bodyChars,
  }
}
