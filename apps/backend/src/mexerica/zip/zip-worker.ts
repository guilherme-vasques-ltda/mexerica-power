// Reads one ZIP from stdin and prints its files, with the text of those that have it, as JSON. It
// runs alone in a process with little memory and time (zip-reader.ts) and writes nothing to disk.
import { endWithoutMemory, pdfPages } from '../search/pdf-text'

import { zipEntries } from './zip-directory'
import { ZIP_LIMITS } from './zip-limits'

import type { ZipFile } from './zip-limits'
import type { ZipEntry } from './zip-directory'

const maxRead = Number(process.argv[2])
const maxChars = Number(process.argv[3])
const maxFileChars = Number(process.argv[4])
const started = Date.now()
let read = 0
let bytesLeft: number = ZIP_LIMITS.expandedBytes
let charsLeft = maxChars

/** Text in UTF-8 or in the older Windows encoding; null for anything else. */
function plainText(bytes: Uint8Array): string | null {
  let text: string

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }

  // eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- they mark a binary file
  return /[\0-\x08\x0e-\x1a]/u.test(text) ? null : text
}

async function open(entry: ZipEntry): Promise<Pick<ZipFile, 'state' | 'text'>> {
  if (entry.unsafe) return { state: 'unsafe' }
  if (entry.locked) return { state: 'locked' }
  if (/\.zip$/iu.test(entry.name)) return { state: 'zip' }
  if (entry.size > ZIP_LIMITS.fileBytes) return { state: 'large' }
  if (
    read >= maxRead ||
    charsLeft <= 0 ||
    entry.size > bytesLeft ||
    Date.now() - started > ZIP_LIMITS.readMs
  )
    return { state: 'skipped' }
  read += 1
  bytesLeft -= entry.size
  const max = Math.min(charsLeft, maxFileChars)

  try {
    const bytes = entry.read()
    let text: string | null
    let partial = false

    if (/\.pdf$/iu.test(entry.name)) {
      const pdf = await pdfPages(new Uint8Array(bytes), ZIP_LIMITS.pdfPages, max)

      text = pdf.pages.join('\n').trim() || null
      partial = pdf.partial
    } else text = plainText(bytes)
    if (text === null) return { state: 'unreadable' }
    partial ||= text.length > max
    text = text.slice(0, max)
    charsLeft -= text.length

    return { state: partial ? 'partial' : 'read', text }
  } catch (error) {
    endWithoutMemory(error)

    return { state: 'unreadable' }
  }
}

async function list() {
  const files: ZipFile[] = []
  let total = 0

  for (const entry of zipEntries(Buffer.from(await Bun.stdin.arrayBuffer()))) {
    total += 1
    // What macOS adds is only counted.
    if (/^__MACOSX\/|(?:^|\/)\.DS_Store$/u.test(entry.name) || files.length >= ZIP_LIMITS.listed)
      continue
    const name = entry.name.replaceAll(/[\p{C}\p{Zl}\p{Zp}]/gu, '\u{FFFD}')

    files.push({
      name: name.slice(0, ZIP_LIMITS.nameChars),
      size: entry.size,
      ...(await open(entry)),
    })
  }

  return { files, total }
}

const answer = await list().catch((error: unknown) => {
  endWithoutMemory(error)

  return null
})

await Bun.write(Bun.stdout, JSON.stringify(answer))
process.exit(0)
