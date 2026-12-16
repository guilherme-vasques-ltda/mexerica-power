// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { extractCsv, extractHtml } from './csv-html'
import { extractDocx } from './docx'
import { chunkTextByLength } from './normalize'
import { extractPdf } from './pdf'
import { extractPptx } from './pptx'
import { finalizeDocument } from './quality'
import { decodeTextBytes, sniffDocumentKind } from './sniff'
import { DEFAULT_DOC_LIMITS, DocExtractError } from './types'
import { extractXlsx } from './xlsx'

import type { DocKind, DocLimits, ExtractedDocument } from './types'

export type ExtractOptions = {
  contentType?: string | null
  maxChars?: number
  maxInputBytes?: number
  timeoutMs?: number
  deadlineAt?: number
}

function buildLimits(options?: ExtractOptions): DocLimits {
  return {
    ...DEFAULT_DOC_LIMITS,
    ...(options?.maxChars ? { maxExtractedChars: options.maxChars } : {}),
    ...(options?.maxInputBytes ? { maxInputBytes: options.maxInputBytes } : {}),
    ...(options?.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  }
}

export function extractDocumentText(
  bytes: Uint8Array,
  fileName: string,
  options?: ExtractOptions,
): ExtractedDocument | null {
  const limits = buildLimits(options)

  if (bytes.byteLength === 0) return null
  const kind = sniffDocumentKind(bytes, fileName, options?.contentType)

  if (!kind) return null
  if (bytes.byteLength > limits.maxInputBytes) {
    return {
      kind,
      status: 'error',
      note: `File exceeds the maximum extraction size (${String(Math.round(limits.maxInputBytes / (1024 * 1024)))} MiB).`,
      segments: [],
      totalChars: 0,
      truncated: false,
    }
  }
  if (kind === 'legacy') {
    return {
      kind: 'legacy',
      status: 'unsupported',
      note: 'Legacy binary Office formats (.doc, .xls, .ppt) cannot be read directly without conversion or runtime tools.',
      segments: [],
      totalChars: 0,
      truncated: false,
    }
  }

  const deadlineAt = options?.deadlineAt ?? Date.now() + limits.timeoutMs

  try {
    if (kind === 'pdf') return extractPdf(bytes, limits, deadlineAt)
    if (kind === 'docx') return extractDocx(bytes, limits, deadlineAt)
    if (kind === 'xlsx') return extractXlsx(bytes, limits, deadlineAt)
    if (kind === 'pptx') return extractPptx(bytes, limits, deadlineAt)

    const text = decodeTextBytes(bytes, true)

    if (text === null) {
      return {
        kind,
        status: 'error',
        note: 'Could not decode text encoding safely.',
        segments: [],
        totalChars: 0,
        truncated: false,
      }
    }
    if (kind === 'csv') return extractCsv(text, fileName, options?.contentType, limits, deadlineAt)
    if (kind === 'html') return extractHtml(text, limits, deadlineAt)

    const { segments, truncated } = chunkTextByLength(
      text,
      4_000,
      'Section',
      limits.maxExtractedChars,
    )

    return finalizeDocument({
      kind: 'text',
      segments,
      truncated,
      maxChars: limits.maxExtractedChars,
      emptyNote: 'The text file is empty.',
    })
  } catch (err) {
    if (err instanceof DocExtractError) {
      return {
        kind,
        status: err.code,
        note: err.message,
        segments: [],
        totalChars: 0,
        truncated: false,
      }
    }

    return {
      kind: kind as DocKind,
      status: 'error',
      note: 'Failed to extract document text safely.',
      segments: [],
      totalChars: 0,
      truncated: false,
    }
  }
}

const MAX_CONCURRENT_EXTRACTIONS = 2
let activeExtractions = 0
const waitQueue: (() => void)[] = []

async function acquireSlot(): Promise<void> {
  if (activeExtractions < MAX_CONCURRENT_EXTRACTIONS) {
    activeExtractions++

    return
  }

  await new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeExtractions++
      resolve()
    })
  })
}

function releaseSlot(): void {
  activeExtractions = Math.max(0, activeExtractions - 1)
  const next = waitQueue.shift()

  if (next) next()
}

export async function extractDocumentTextSafe(
  bytes: Uint8Array,
  fileName: string,
  options?: ExtractOptions,
): Promise<ExtractedDocument | null> {
  await acquireSlot()
  try {
    return extractDocumentText(bytes, fileName, options)
  } finally {
    releaseSlot()
  }
}
