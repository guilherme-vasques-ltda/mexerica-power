// The files whose text the search reads: a PDF by its pages, a .zip by the files in it.
import { ZIP_LIMITS } from '../zip/zip-limits'
import { readZip } from '../zip/zip-reader'

import { readPdf } from './pdf-reader'
import { PAGE_BREAK } from './snippet'
import { MAX_PER_ATTACHMENT_CHARS } from './types'

export const FILE_TYPES = { pdf: 'application/pdf', zip: 'application/zip' } as const

const ZIP_FILE_CHARS = 16_000

export function fileKind(name: string, type?: string | null): keyof typeof FILE_TYPES | null {
  if (type?.toLowerCase() === FILE_TYPES.pdf || /\.pdf$/iu.test(name)) return 'pdf'

  return /^application\/(?:x-)?zip(?:-compressed)?$/iu.test(type ?? '') || /\.zip$/iu.test(name)
    ? 'zip'
    : null
}

/** Each file of the .zip in the place of a page: its name, a line break and its text. */
async function readZipText(bytes: Uint8Array, signal?: AbortSignal, lastTry = true) {
  const zip = await readZip(bytes, signal, {
    chars: MAX_PER_ATTACHMENT_CHARS,
    fileChars: ZIP_FILE_CHARS,
    listOnStop: lastTry,
  })

  if (!zip?.files.length) return null

  return {
    text: zip.files
      .map(({ name, text }) => `${name}\n${text?.replaceAll(PAGE_BREAK, ' ') ?? ''}`)
      .join(PAGE_BREAK),
    partial:
      zip.total > zip.files.length ||
      zip.files.some(({ state }) => state === 'partial' || state === 'skipped'),
  }
}

/**
 * The text to search in a PDF or a .zip, or null when there is none. It throws when the reader
 * stops; on the last try, a .zip still gives the names in it.
 */
export const readFileText = (
  bytes: Uint8Array,
  kind: keyof typeof FILE_TYPES,
  signal?: AbortSignal,
  lastTry?: boolean,
): Promise<{ text: string; partial: boolean; missingPages?: number[] } | null> =>
  kind === 'zip' ? readZipText(bytes, signal, lastTry) : readPdf(bytes, signal)
