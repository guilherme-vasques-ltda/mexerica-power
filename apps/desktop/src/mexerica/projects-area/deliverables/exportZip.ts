// Downloading deliverables as one ZIP (MEP-1298). Pure: the page reads each deliverable and
// hands the list here; nothing touches the disk or the network.
//
// Every deliverable becomes a Markdown file inside its folder. A File/Page with a link stays a
// `.md` file (the same extension as every other deliverable) whose text ends with the link as a
// Markdown link, so the file opens in any reader on all three systems.
import { strToU8, zipSync } from 'fflate'

import type { DeliverableKind } from './contract.ts'

export const ZIP_LIMITS = {
  maxItems: 200,
  maxBytes: 50 * 1024 * 1024,
  maxNameLength: 120,
  folderDepth: 3,
} as const

const FALLBACK = 'sem-titulo'
const EXTENSION = '.md'
const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/gu
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/iu

export type ZipDeliverable = {
  folder: string
  title: string
  kind: DeliverableKind
  content: string
  link: string | null
}

export type ZipResult =
  | { ok: true; bytes: Uint8Array; count: number; bytesIn: number }
  | { ok: false; reason: 'too_many_items'; count: number; limit: number }
  | { ok: false; reason: 'too_large'; bytes: number; limit: number }

const clip = (value: string, max: number) => Array.from(value).slice(0, max).join('')

function stripEnd(value: string, chars: string): string {
  let end = value.length

  while (end > 0 && chars.includes(value[end - 1] ?? '')) end -= 1

  return value.slice(0, end)
}

function stripLeadingDots(value: string): string {
  let start = 0

  while (value[start] === '.') start += 1

  return value.slice(start)
}

function cleanPart(raw: string, max: number): string {
  const filtered = raw.replace(FORBIDDEN, '').trim()
  let name = stripEnd(stripLeadingDots(filtered), '. ').trim()

  if (RESERVED.test(name)) name = `_${name}`
  name = stripEnd(clip(name, max), '. ').trim()
  if (!name) return FALLBACK
  if (RESERVED.test(name)) name = clip(`_${name}`, max)

  return name || FALLBACK
}

/** The safe filename of one deliverable, always ending in `.md`, at most 120 characters. */
export function safeDeliverableName(title: string): string {
  const withoutExtension = title.replace(/\.md$/iu, '')
  const stem = cleanPart(withoutExtension, ZIP_LIMITS.maxNameLength - EXTENSION.length)

  return `${stem}${EXTENSION}`
}

/** The safe folder path (up to three levels) a deliverable lands in; empty means the ZIP root. */
export function safeFolderPath(folder: string): string {
  const parts = folder
    .split(/[\\/]+/u)
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== '.' && part !== '..')
    .slice(0, ZIP_LIMITS.folderDepth)
    .map((part) => cleanPart(part, ZIP_LIMITS.maxNameLength))

  return parts.join('/')
}

function uniquePath(folder: string, title: string, used: Set<string>): string {
  const name = safeDeliverableName(title)
  const stem = name.slice(0, -EXTENSION.length)
  let attempt = 1

  for (;;) {
    const suffix = attempt === 1 ? '' : `-${String(attempt)}`
    const maxStem = ZIP_LIMITS.maxNameLength - EXTENSION.length - suffix.length
    const clipped = stripEnd(clip(stem, maxStem), '. ') || FALLBACK
    const candidate = `${clipped}${suffix}${EXTENSION}`
    const path = folder ? `${folder}/${candidate}` : candidate

    if (!used.has(path.toLowerCase())) return path
    attempt += 1
  }
}

function markdownFor(item: ZipDeliverable): string {
  const text = item.content
  const hasText = text.trim() !== ''

  if (item.link) {
    const link = `[${item.title}](${item.link})`

    return hasText ? `${text.trimEnd()}\n\n${link}\n` : `${link}\n`
  }

  return hasText ? text : `# ${item.title}\n`
}

/** Builds the ZIP bytes, or explains which limit stopped it. */
export function buildDeliverablesZip(items: ZipDeliverable[]): ZipResult {
  if (items.length > ZIP_LIMITS.maxItems)
    return {
      ok: false,
      reason: 'too_many_items',
      count: items.length,
      limit: ZIP_LIMITS.maxItems,
    }
  const folders = items.map((item) => safeFolderPath(item.folder))
  const used = new Set<string>()

  for (const folder of folders) {
    if (!folder) continue
    let prefix = ''

    for (const part of folder.split('/')) {
      prefix = prefix ? `${prefix}/${part}` : part
      used.add(prefix.toLowerCase())
    }
  }
  const entries: Record<string, Uint8Array> = {}
  let bytesIn = 0

  for (const [index, item] of items.entries()) {
    const path = uniquePath(folders[index] ?? '', item.title, used)

    used.add(path.toLowerCase())
    const data = strToU8(markdownFor(item))

    bytesIn += data.length
    if (bytesIn > ZIP_LIMITS.maxBytes)
      return { ok: false, reason: 'too_large', bytes: bytesIn, limit: ZIP_LIMITS.maxBytes }
    entries[path] = data
  }
  const bytes = zipSync(entries, { level: 6 })

  if (bytes.length > ZIP_LIMITS.maxBytes)
    return { ok: false, reason: 'too_large', bytes: bytes.length, limit: ZIP_LIMITS.maxBytes }

  return { ok: true, bytes, count: items.length, bytesIn }
}
