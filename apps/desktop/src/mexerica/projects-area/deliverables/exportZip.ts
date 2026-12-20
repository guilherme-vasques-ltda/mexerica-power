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
  maxNameBytes: 255,
  folderDepth: 3,
} as const

const FALLBACK = 'sem-titulo'
const EXTENSION = '.md'
const FORBIDDEN = /[<>:"/\\|?*\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u
const SLASH_LOOKALIKES = /[\u2044\u2215\u2216\u29F8\u29F9]/u
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?=\.|$)/iu
const encoder = new TextEncoder()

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

const unsafe = (char: string) =>
  FORBIDDEN.test(char) || SLASH_LOOKALIKES.test(char) || FORBIDDEN.test(char.normalize('NFKC'))

/** Whole code points only, within both the character and the UTF-8 byte limit. */
function clip(value: string, maxChars: number, maxBytes: number): string {
  let out = ''
  let chars = 0
  let bytes = 0

  for (const char of value) {
    const size = encoder.encode(char).length

    if (chars + 1 > maxChars || bytes + size > maxBytes) break
    out += char
    chars += 1
    bytes += size
  }

  return out
}

function stripEnd(value: string, chars: string): string {
  let end = value.length

  while (end > 0 && chars.includes(value[end - 1] ?? '')) end -= 1

  return value.slice(0, end)
}

const dotLike = (char: string) => /^\.+$/u.test(char.normalize('NFKC'))

function stripLeadingDots(value: string): string {
  let start = 0

  while (start < value.length && dotLike(value[start] ?? '')) start += 1

  return value.slice(start)
}

function cleanPart(raw: string, maxChars: number, maxBytes: number, fallback: string): string {
  const filtered = Array.from(raw.normalize('NFC'))
    .filter((char) => !unsafe(char))
    .join('')
    .trim()
  let name = stripEnd(stripLeadingDots(filtered), '. ').trim()

  if (RESERVED.test(name)) name = `_${name}`
  name = stripEnd(clip(name, maxChars, maxBytes), '. ').trim()

  return name || fallback
}

/** A safe single-segment filename on macOS, Windows and Linux that always ends in `extension`. */
export function safeFileName(name: string, extension: string, fallback = FALLBACK): string {
  const stem =
    extension && name.toLowerCase().endsWith(extension) ? name.slice(0, -extension.length) : name

  return `${cleanPart(
    stem,
    ZIP_LIMITS.maxNameLength - extension.length,
    ZIP_LIMITS.maxNameBytes - encoder.encode(extension).length,
    fallback,
  )}${extension}`
}

/** The safe filename of one deliverable, always ending in `.md`, at most 120 characters. */
export function safeDeliverableName(title: string, fallback = FALLBACK): string {
  return safeFileName(title, EXTENSION, fallback)
}

/** The safe folder path (up to three levels) a deliverable lands in; empty means the ZIP root. */
export function safeFolderPath(folder: string, fallback = FALLBACK): string {
  const parts = folder
    .split(/[\\/]+/u)
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== '.' && part !== '..')
    .slice(0, ZIP_LIMITS.folderDepth)
    .map((part) => cleanPart(part, ZIP_LIMITS.maxNameLength, ZIP_LIMITS.maxNameBytes, fallback))

  return parts.join('/')
}

/** Windows and macOS ignore case and Unicode normalization when comparing names. */
const sameNameKey = (path: string) => path.normalize('NFC').toUpperCase().toLowerCase()

/** Folders differing only in case share the spelling seen first, so the ZIP has one of each. */
function canonicalFolder(folder: string, seen: Map<string, string>): string {
  let path = ''

  for (const part of folder ? folder.split('/') : []) {
    const candidate = path ? `${path}/${part}` : part
    const key = sameNameKey(candidate)

    if (!seen.has(key)) seen.set(key, candidate)
    path = seen.get(key) ?? candidate
  }

  return path
}

function uniquePath(folder: string, title: string, used: Set<string>, fallback: string): string {
  const name = safeDeliverableName(title, fallback)
  const stem = name.slice(0, -EXTENSION.length)
  let attempt = 1

  for (;;) {
    const suffix = attempt === 1 ? '' : `-${String(attempt)}`
    const clipped =
      stripEnd(
        clip(
          stem,
          ZIP_LIMITS.maxNameLength - EXTENSION.length - suffix.length,
          ZIP_LIMITS.maxNameBytes - EXTENSION.length - suffix.length,
        ),
        '. ',
      ) || fallback
    const candidate = `${clipped}${suffix}${EXTENSION}`
    const path = folder ? `${folder}/${candidate}` : candidate

    if (!used.has(sameNameKey(path))) return path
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

/** Builds the ZIP bytes, or explains which limit stopped it; `untitled` names a name left empty. */
export function buildDeliverablesZip(
  items: ZipDeliverable[],
  { untitled = FALLBACK }: { untitled?: string } = {},
): ZipResult {
  if (items.length > ZIP_LIMITS.maxItems)
    return {
      ok: false,
      reason: 'too_many_items',
      count: items.length,
      limit: ZIP_LIMITS.maxItems,
    }
  const fallback = safeFileName(untitled, '', FALLBACK)
  const seen = new Map<string, string>()
  const folders = items.map((item) => canonicalFolder(safeFolderPath(item.folder, fallback), seen))
  const used = new Set(seen.keys())
  const entries: Record<string, Uint8Array> = {}
  let bytesIn = 0

  for (const [index, item] of items.entries()) {
    const path = uniquePath(folders[index] ?? '', item.title, used, fallback)

    used.add(sameNameKey(path))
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
