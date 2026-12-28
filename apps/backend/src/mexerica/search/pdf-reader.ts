import { fileURLToPath } from 'node:url'

import { readLimited } from './limited-process'
import { PAGE_BREAK } from './snippet'
import { MAX_PER_ATTACHMENT_CHARS } from './types'

import type { ProcessLimits } from './limited-process'

export const PDF_LIMITS = {
  bytes: 25 * 1024 * 1024,
  pages: 300,
  chars: MAX_PER_ATTACHMENT_CHARS,
  memoryKb: 600_000,
  cpuSeconds: 15,
  wallMs: 30_000,
} as const

// JSON escapes a character into six at most.
const MAX_ANSWER_BYTES = PDF_LIMITS.chars * 6 + 64 * 1024
const WORKER = fileURLToPath(new URL('./pdf-worker.ts', import.meta.url))

/** The PDF's text with its pages apart, or null when it has none; throws when the reader stops. */
export async function readPdf(
  bytes: Uint8Array,
  signal?: AbortSignal,
  limits: ProcessLimits = PDF_LIMITS,
): Promise<{ text: string; partial: boolean; missingPages?: number[] } | null> {
  if (bytes.byteLength > PDF_LIMITS.bytes) return null
  const answer = await readLimited<{
    pages: string[] | null
    partial?: boolean
    missingPages?: number[]
  }>(WORKER, [PDF_LIMITS.pages, PDF_LIMITS.chars], bytes, limits, MAX_ANSWER_BYTES, signal)
  const text = answer.pages?.join(PAGE_BREAK) ?? ''

  return text.trim()
    ? {
        text,
        partial: answer.partial === true,
        ...(answer.missingPages?.length ? { missingPages: answer.missingPages } : {}),
      }
    : null
}
