// Reads and checks what the Wiki AI answered in the book's text format. Invalid parts, invented
// pages and anything carrying a secret are discarded.
import { redactSecrets } from '@/lib/secrets/scan'
import { carriesCredential } from '@/mexerica/redaction'

import { WIKI_LIMITS } from './schema'
import { stripContacts } from './text'

export type BlockDraft = { heading?: string; text: string }
export type PageName = { title: string; about: string }
export type UpdatePart = BlockDraft & { page: string; remove?: true }
export type NewPageDraft = { parent?: string; title: string; about: string; blocks: BlockDraft[] }
export type UpdateReply = { parts: UpdatePart[]; newPages: NewPageDraft[]; reason?: string }

const REMOVE = /^\(remove\)$/iu

export const carriesSecret = async (text: string) =>
  carriesCredential(text) || (await redactSecrets(text)).matches.length > 0

/** One line of at most `max` characters, cut at a word; nothing when empty or carrying a secret. */
export async function cleanLine(value: unknown, max: number): Promise<string | undefined> {
  if (typeof value !== 'string') return undefined
  const text = stripContacts(value).replaceAll(/\s+/gu, ' ').trim()

  if (!text || (await carriesSecret(text))) return undefined
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const word = cut.lastIndexOf(' ')

  return `${cut.slice(0, word > max / 2 ? word : cut.length).trimEnd()}…`
}

/** Splits a page's Markdown at its "## " headings, leaving the ones inside code alone. */
export async function blocksFromMarkdown(markdown: string): Promise<BlockDraft[]> {
  const sections: { heading?: string; lines: string[] }[] = [{ lines: [] }]
  let code = false

  for (const line of stripContacts(markdown).split('\n')) {
    if (/^\s*(?:```|~~~)/u.test(line)) code = !code
    if (!code && /^## +\S/u.test(line)) sections.push({ heading: line.slice(3), lines: [] })
    else sections.at(-1)!.lines.push(line)
  }
  const blocks: BlockDraft[] = []

  for (const section of sections) {
    const text = section.lines.join('\n').trim()
    const heading = await cleanLine(section.heading, WIKI_LIMITS.heading)

    if (!text || text.length > WIKI_LIMITS.text || (section.heading && !heading)) continue
    if (blocks.some((block) => block.heading === heading) || (await carriesSecret(text))) continue
    blocks.push({ ...(heading ? { heading } : {}), text })
  }

  return blocks
}

/** The "=== " sections of an answer, or null when it is not in the book's format at all. */
function sectionsOf(reply: string) {
  const parts = reply.split(/^=== */mu).slice(1)

  return parts.length
    ? parts.map((part) => {
        const [header = '', ...body] = part.split('\n')

        return {
          fields: header.split('|').map((field) => field.trim()),
          body: body.join('\n').trim(),
        }
      })
    : null
}

/** Pages written from scratch, each under "=== id". */
export async function parsePageWrites(
  reply: string,
  asked: ReadonlySet<string>,
): Promise<Map<string, BlockDraft[]> | null> {
  const sections = sectionsOf(reply)

  if (!sections) return null
  const pages = new Map<string, BlockDraft[]>()

  for (const { fields, body } of sections) {
    const id = fields[0] ?? ''

    if (!asked.has(id) || pages.has(id)) continue
    const blocks = await blocksFromMarkdown(body)

    if (blocks.length) pages.set(id, blocks)
  }

  return pages
}

/** Titles given to pages, each as "=== id | title | sentence". */
export async function parsePageNames(
  reply: string,
  asked: ReadonlySet<string>,
): Promise<Map<string, PageName> | null> {
  const sections = sectionsOf(reply)

  if (!sections) return null
  const names = new Map<string, PageName>()

  for (const {
    fields: [id = '', first, ...rest],
  } of sections) {
    const title = await cleanLine(first, WIKI_LIMITS.pageTitle)

    if (!title || !asked.has(id)) continue
    names.set(id, {
      title,
      about: (await cleanLine(rest.join(' | '), WIKI_LIMITS.pageAbout)) ?? title,
    })
  }

  return names
}

/**
 * The parts an update changed. `sent` pages can be rewritten; the `known` ones, which the AI saw
 * only by title, can gain a part or a page inside them.
 */
export async function parseUpdateReply(
  reply: string,
  { sent, known }: { sent: ReadonlySet<string>; known: ReadonlySet<string> },
): Promise<UpdateReply | null> {
  const sections = sectionsOf(reply)

  if (!sections) return null
  const result: UpdateReply = { parts: [], newPages: [] }

  for (const { fields, body } of sections) {
    const [first = '', second = '', third, ...rest] = fields

    if (first === 'none') continue
    if (first === 'reason') {
      result.reason = await cleanLine(body || second, 300)
      continue
    }
    if (first === 'new') {
      const title = await cleanLine(third, WIKI_LIMITS.pageTitle)
      const blocks = await blocksFromMarkdown(body)

      if (title && blocks.length)
        result.newPages.push({
          ...(known.has(second) ? { parent: second } : {}),
          title,
          about: (await cleanLine(rest.join(' | '), WIKI_LIMITS.pageAbout)) ?? title,
          blocks,
        })
      continue
    }
    if (!known.has(first)) continue
    const heading = await cleanLine(second.replace(/^#+\s*/u, ''), WIKI_LIMITS.heading)

    if (!sent.has(first) && !heading) continue
    if (REMOVE.test(body)) {
      if (sent.has(first) && heading)
        result.parts.push({ page: first, heading, text: '', remove: true })
      continue
    }
    for (const block of await blocksFromMarkdown(heading ? `## ${heading}\n${body}` : body))
      if (block.heading || sent.has(first)) result.parts.push({ page: first, ...block })
  }

  return result
}
