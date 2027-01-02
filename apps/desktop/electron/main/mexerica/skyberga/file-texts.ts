// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds a file by its name, reads a text file and writes a new one, with no window and no pointer.
// Only inside the person's Desktop, Documents and Downloads. What may be a secret never leaves here,
// and nothing that is already there is written over.
import { constants } from 'node:fs'
import { mkdir, open, readdir, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

import { LINE_MAX } from './decision-redaction.ts'
import { isMade, isOrders, keepsSecrets } from './file-secrets.ts'
import { entry, isInside, isMovePath, MOVE_FOLDERS, placeIn } from './file-moves.ts'
import { born, redactLineKeepingDates } from './readable-dates.ts'
import { fold } from './saved/fold.ts'
import { namesSecret, saysSecret } from './saved/secrets.ts'

import type { Folders } from './file-moves.ts'

export type FileTextStep =
  | { action: 'find_files'; name: string }
  | { action: 'read_file'; from: string }
  | { action: 'write_file'; to: string; text: string }
/** What a step brings back for the Agent, with what is covered marked as on the screen. */
export type FileFacts = {
  /** Paths as the other steps take them. */
  files?: string[]
  /** There may be others: too many, in a folder that did not open, or with a name that is not shown. */
  more?: true
  text?: string
  /** The text goes on after this. */
  cut?: true
}
type FileTextResult =
  'done' | 'not_found' | 'target_changed' | 'invalid_request' | 'locked' | 'failed'
type Told = { result: FileTextResult; facts?: FileFacts }

const READS = new Set(['.txt', '.text', '.md', '.markdown', '.csv', '.tsv', '.log', '.json'])
/** Where a name is in one line and what it is in another. */
const TABLES = new Set(['.csv', '.tsv', '.json'])
/** Nothing here runs, opens a page or has a formula when the person opens it. */
const WRITES = new Set(['.txt', '.md'])
const MAX_BYTES = 256 * 1024
/** What one answer of the Agent's tool takes, about six pages. */
const MAX_TEXT = 12_000
const MAX_FOUND = 20
const COVERED = '[redacted]'
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY/u

export function readFileText(value: Record<string, unknown>): FileTextStep | null {
  const { action, name, from, to, text, ...rest } = value
  const given = (...keys: string[]) =>
    !Object.keys(rest).length &&
    Object.keys(value).every((key) => key === 'action' || keys.includes(key))

  if (action === 'find_files')
    return given('name') && typeof name === 'string' && name.length <= 200 && wordsOf(name).length
      ? { action, name }
      : null
  if (action === 'read_file') return given('from') && isMovePath(from) ? { action, from } : null

  return action === 'write_file' &&
    given('to', 'text') &&
    isMovePath(to) &&
    typeof text === 'string' &&
    text.length > 0 &&
    text.length <= MAX_TEXT &&
    !text.includes(COVERED)
    ? { action, to, text }
    : null
}

const wordsOf = (name: string) =>
  fold(name)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)

const linesOf = (text: string) => text.split(/\r\n|[\r\n\u2028\u2029]/u)

/** The text as the Agent may see it, line by line. */
function cover(text: string) {
  const birth = born(text)
  const shown: string[] = []
  let above = ''
  let length = 0

  for (const line of linesOf(text)) {
    length += line.length + 1
    if (line.length > LINE_MAX || length > MAX_TEXT) return { text: shown.join('\n'), cut: true }
    // "Code:" alone, and what it is in the next line.
    const told = line.trim() && namesSecret(above) && /[:=：]\s*$/u.test(above)
    const covered =
      told || saysSecret(line) || isMade(line)
        ? COVERED
        : redactLineKeepingDates(line, above, birth)

    shown.push(covered === line.normalize('NFKC').trim() ? line : covered)
    if (line.trim()) above = line
  }

  return { text: shown.join('\n'), cut: false }
}

const isShown = (path: string) =>
  path.split('/').every((name) => redactLineKeepingDates(name) === name.normalize('NFKC').trim())

export function createFileTexts(folder: Folders) {
  async function find(name: string, signal: AbortSignal): Promise<Told> {
    const wanted = wordsOf(name)
    const files: string[] = []
    let more = false
    let folders: { disk: string; path: string }[] = MOVE_FOLDERS.map((root) => ({
      disk: folder(root),
      path: root,
    }))

    // The ones nearest to the three folders come first.
    while (folders.length && files.length < MAX_FOUND) {
      const next: typeof folders = []

      for (const { disk, path } of folders) {
        if (signal.aborted) return { result: 'invalid_request' }
        const inside = await readdir(disk, { withFileTypes: true }).catch(() => {
          more = true

          return []
        })

        for (const one of inside.toSorted((a, b) => a.name.localeCompare(b.name))) {
          const own = `${path}/${one.name.normalize('NFC')}`

          if (!isMovePath(own) || !(one.isFile() || one.isDirectory())) continue
          const said = fold(one.name)

          // An app or a library of photos is one thing for the person, and not a folder.
          if (one.isDirectory() && !extname(one.name))
            next.push({ disk: join(disk, one.name), path: own })
          if (!wanted.every((word) => said.includes(word))) continue
          if (files.length === MAX_FOUND || !isShown(own)) more = true
          else files.push(own)
        }
      }
      folders = next
    }

    return files.length || more
      ? { result: 'done', facts: { files, ...(more && { more: true }) } }
      : { result: 'not_found' }
  }

  async function read(from: string): Promise<Told> {
    const { base, path } = placeIn(folder, from)

    if (!READS.has(extname(path).toLowerCase())) return { result: 'invalid_request' }
    if (namesSecret(basename(path, extname(path)))) return { result: 'locked' }
    const there = await entry(path)

    if (!there) return { result: 'not_found' }
    if (!there.isFile() || !(await isInside(base, path))) return { result: 'invalid_request' }
    // A link in its place does not open, and a pipe does not hold it.
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    )

    try {
      const { size } = await file.stat().then((stat) => (stat.isFile() ? stat : { size: Infinity }))

      if (size > MAX_BYTES || !(await isInside(base, path))) return { result: 'invalid_request' }
      const bytes = await file.readFile()
      let text: string

      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        return { result: 'invalid_request' }
      }
      if (text.includes('\0')) return { result: 'invalid_request' }
      if (
        PRIVATE_KEY.test(text) ||
        keepsSecrets(linesOf(text), TABLES.has(extname(path).toLowerCase()))
      )
        return { result: 'locked' }
      const shown = cover(text)

      return { result: 'done', facts: { text: shown.text, ...(shown.cut && { cut: true }) } }
    } finally {
      await file.close()
    }
  }

  async function write(to: string, text: string): Promise<Told> {
    const { base, path: asked } = placeIn(folder, to)
    const path = extname(asked) ? asked : `${asked}.txt`

    if (isOrders(path) || !WRITES.has(extname(path).toLowerCase()) || !(await isInside(base, path)))
      return { result: 'invalid_request' }
    await mkdir(dirname(path), { recursive: true })
    if (!(await isInside(base, path))) return { result: 'invalid_request' }
    // Fails when something has the name, a link too.
    const file = await open(path, 'wx+')

    try {
      await file.writeFile(text, 'utf8')
      await file.sync()
      const written = Buffer.alloc(Buffer.byteLength(text) + 1)
      const { bytesRead } = await file.read(written, 0, written.length, 0)

      if (written.toString('utf8', 0, bytesRead) === text) return { result: 'done' }
      throw new Error('The file does not hold the text')
    } catch {
      await unlink(path).catch(() => {})

      return { result: 'failed' }
    } finally {
      await file.close()
    }
  }

  return async (step: FileTextStep, signal: AbortSignal): Promise<Told> => {
    try {
      if (step.action === 'find_files') return await find(step.name, signal)
      if (step.action === 'read_file') return await read(step.from)

      return await write(step.to, step.text)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { result: 'target_changed' }

      // Nothing changed when it only looked.
      return { result: step.action === 'write_file' ? 'failed' : 'invalid_request' }
    }
  }
}
