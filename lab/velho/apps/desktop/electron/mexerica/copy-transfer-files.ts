import { lstat, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  clipName,
  FORBIDDEN,
  RESERVED,
  SLASH_LOOKALIKES,
  stripTrailing,
} from '../../shared/mexerica/deliverables-zip.ts'

const COPY_LIFETIME_MS = 60 * 60_000
const COPY_PREFIX = 'copy-'
const MAX_NAME_BYTES = 255

const LEADING_PATH = /^(?:\.*[/\\])+/u
const JOINER = /[\u200C\u200D]/u
const JOINABLE_END = /[^\p{ASCII}\p{Cf}]$/u

const unsafe = (char: string) =>
  FORBIDDEN.test(char) || SLASH_LOOKALIKES.test(char) || /[/\\]/.test(char.normalize('NFKC'))

export function safeCopiedName(name: string): string {
  let clean = ''

  // Joiners shape letters in Bengali or Persian and hold emoji together, so they stay after those.
  for (const char of name.normalize('NFC').replace(LEADING_PATH, '')) {
    if (!unsafe(char) || (JOINER.test(char) && JOINABLE_END.test(clean))) clean += char
  }
  clean = stripTrailing(clean, '. ').trim()
  if (/^[.\s]*$/u.test(clean.normalize('NFKC'))) return 'file'
  if (RESERVED.test(clean)) clean = `_${clean}`
  const extension = clipName(extname(clean), 64, 64)
  const stem = clean.slice(0, clean.length - extname(clean).length)

  return stripTrailing(
    clipName(stem, 255, MAX_NAME_BYTES - Buffer.byteLength(extension)) + extension,
    '. ',
  )
}

export function copiedFileFormats(path: string, platform: NodeJS.Platform): Record<string, string> {
  const uri = pathToFileURL(path).href

  // Electron maps the URI list to the native file-list format. Linux file
  // managers such as Thunar use GNOME's clipboard format to distinguish copy from cut.
  return {
    'text/uri-list': uri,
    ...(platform === 'linux'
      ? { 'electron application/osclipboard;format="x-special/gnome-copied-files"': `copy\n${uri}` }
      : {}),
  }
}

async function privateRoot(root: string) {
  await mkdir(root, { mode: 0o700, recursive: true })
  const entry = await lstat(root)

  if (!entry.isDirectory() || (process.platform !== 'win32' && (entry.mode & 0o077) !== 0)) {
    throw new Error('Copy directory is not private')
  }
}

const removeCopy = (directory: string) =>
  rm(directory, { force: true, recursive: true }).catch(() => {})

const scheduleRemoval = (directory: string, inMs: number) =>
  setTimeout(() => void removeCopy(directory), inMs).unref()

export async function stageCopiedFile(root: string, name: string, bytes: Uint8Array) {
  const fileName = safeCopiedName(name)

  await privateRoot(root)
  const directory = await mkdtemp(join(root, COPY_PREFIX))
  const path = join(directory, fileName)
  const remove = () => removeCopy(directory)

  try {
    await writeFile(path, bytes, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    await remove()
    throw error
  }

  return {
    path,
    remove,
    retainForPaste: () => scheduleRemoval(directory, COPY_LIFETIME_MS),
  }
}

export async function removeStaleCopies(root: string) {
  const directory = await lstat(root).catch(() => null)

  if (!directory?.isDirectory()) return
  const now = Date.now()
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])

  await Promise.all(
    entries.map(async (entry) => {
      if (!entry.isDirectory() || !/^copy-[A-Za-z0-9]{6}$/.test(entry.name)) return
      const path = join(root, entry.name)
      const stat = await lstat(path).catch(() => null)

      if (!stat?.isDirectory()) return
      const remaining = stat.mtimeMs + COPY_LIFETIME_MS - now

      if (remaining > 0) scheduleRemoval(path, Math.min(remaining, COPY_LIFETIME_MS))
      else await removeCopy(path)
    }),
  )
}
