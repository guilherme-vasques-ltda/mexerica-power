// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { formatPageRanges } from './normalize'
import { tokenizePdfContent } from './pdf-lexer'
import {
  collectPdfPages,
  defaultPdfFontDecoder,
  fontDecodersForResources,
  mergePdfResources,
  readPageContentBytes,
} from './pdf-pages'
import { isPdfDict, isPdfRef, isPdfStream, openPdfDocument, pdfNameValue } from './pdf-xref'
import { finalizeDocument } from './quality'
import { DEFAULT_DOC_LIMITS, DocExtractError, checkDeadline } from './types'

import type { FontDecoder } from './pdf-cmap'
import type { ContentToken } from './pdf-lexer'
import type { PageNode } from './pdf-pages'
import type { PdfDict, PdfDocument } from './pdf-xref'
import type { DocLimits, DocSegment, ExtractedDocument } from './types'

type RunStats = {
  chunks: string[]
  mapped: number
  unmapped: number
  tokenizedBytes: number
  maxTokenizedBytes: number
}

function executeContentTokens(
  tokens: ContentToken[],
  doc: PdfDocument,
  resources: PdfDict | null,
  stats: RunStats,
  visitedXObjects: Set<number>,
  depth: number,
  deadlineAt?: number,
): void {
  const decoders = fontDecodersForResources(doc, resources)
  const xObjects = resources ? doc.resolve(resources.get('XObject')) : null
  const operands: ContentToken[] = []
  let activeFont: FontDecoder = defaultPdfFontDecoder
  let inText = false
  let yPos = 0

  const appendNewline = () => {
    const last = stats.chunks.at(-1)

    if (last && !last.endsWith('\n')) stats.chunks.push('\n')
  }

  const emitBytes = (raw: Uint8Array) => {
    const res = activeFont(raw)

    if (res.text) stats.chunks.push(res.text)
    stats.mapped += res.mapped
    stats.unmapped += res.unmapped
  }

  for (const tok of tokens) {
    checkDeadline(deadlineAt)
    if (tok.type !== 'op') {
      operands.push(tok)
      continue
    }
    const op = tok.value

    if (op === 'BT') {
      inText = true
      yPos = 0
    } else if (op === 'ET') {
      if (inText) appendNewline()
      inText = false
    } else if (op === 'Tf' && operands.length >= 2) {
      const fontTok = operands[operands.length - 2]

      if (fontTok?.type === 'name')
        activeFont = decoders.get(fontTok.value) ?? defaultPdfFontDecoder
    } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
      const dy = operands[operands.length - 1]

      if (dy?.type === 'num' && Math.abs(dy.value) > 1) appendNewline()
    } else if (op === 'Tm' && operands.length >= 6) {
      const ny = operands[operands.length - 1]

      if (ny?.type === 'num' && Math.abs(ny.value - yPos) > 1) {
        if (yPos !== 0) appendNewline()
        yPos = ny.value
      }
    } else if (op === 'T*') {
      appendNewline()
    } else if (op === 'Tj' && operands.length >= 1) {
      const arg = operands[operands.length - 1]

      if (arg?.type === 'bytes') emitBytes(arg.value)
    } else if ((op === "'" || op === '"') && operands.length >= (op === '"' ? 3 : 1)) {
      appendNewline()
      const arg = operands[operands.length - 1]

      if (arg?.type === 'bytes') emitBytes(arg.value)
    } else if (op === 'TJ' && operands.length >= 1) {
      const arr = operands[operands.length - 1]

      if (arr?.type === 'array') {
        for (const item of arr.value) {
          if (item.type === 'bytes') emitBytes(item.value)
          else if (item.type === 'num' && item.value < -120) stats.chunks.push(' ')
        }
      }
    } else if (op === 'Do' && operands.length >= 1 && depth < 8 && isPdfDict(xObjects)) {
      const nameTok = operands[operands.length - 1]
      const refOrObj = nameTok?.type === 'name' ? xObjects.get(nameTok.value) : undefined
      const refNum = isPdfRef(refOrObj) ? refOrObj.num : -1

      if (refNum < 0 || !visitedXObjects.has(refNum)) {
        if (refNum >= 0) visitedXObjects.add(refNum)
        const xObj = doc.resolve(refOrObj)

        if (isPdfStream(xObj) && pdfNameValue(doc.resolve(xObj.dict.get('Subtype'))) === 'Form') {
          const formResVal = doc.resolve(xObj.dict.get('Resources'))
          const formRes = mergePdfResources(resources, isPdfDict(formResVal) ? formResVal : null)
          const formBytes = doc.decodeStream(xObj)

          stats.tokenizedBytes += formBytes.byteLength
          if (stats.tokenizedBytes > stats.maxTokenizedBytes) {
            throw new DocExtractError('error', 'PDF content stream budget exceeded')
          }
          const formTokens = tokenizePdfContent(formBytes, deadlineAt)

          executeContentTokens(
            formTokens,
            doc,
            formRes,
            stats,
            visitedXObjects,
            depth + 1,
            deadlineAt,
          )
        }
      }
    }
    operands.length = 0
  }
}

export function extractPdf(
  bytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ExtractedDocument {
  const doc = openPdfDocument(bytes, limits, deadlineAt)
  const root = doc.resolve(doc.trailer.get('Root'))

  if (!isPdfDict(root)) throw new DocExtractError('error', 'Missing PDF /Root catalog')
  const pages: PageNode[] = []
  const { truncatedByPages } = collectPdfPages(
    doc,
    root.get('Pages'),
    null,
    new Set<number>(),
    pages,
    limits.pdfMaxPages,
    deadlineAt,
  )

  if (pages.length === 0) throw new DocExtractError('error', 'PDF contains no readable pages')
  const segments: DocSegment[] = []
  const emptyPages: number[] = []
  let totalMapped = 0
  let totalUnmapped = 0
  let totalTokenizedBytes = 0

  pages.forEach((page, idx) => {
    checkDeadline(deadlineAt)
    const stats: RunStats = {
      chunks: [],
      mapped: 0,
      unmapped: 0,
      tokenizedBytes: totalTokenizedBytes,
      maxTokenizedBytes: limits.pdfMaxTotalStreamBytes,
    }
    const streams = readPageContentBytes(doc, page.dict.get('Contents'))

    for (const contentBytes of streams) {
      stats.tokenizedBytes += contentBytes.byteLength
      if (stats.tokenizedBytes > limits.pdfMaxTotalStreamBytes) {
        throw new DocExtractError('error', 'PDF content stream budget exceeded')
      }
      const tokens = tokenizePdfContent(contentBytes, deadlineAt)

      executeContentTokens(tokens, doc, page.resources, stats, new Set<number>(), 0, deadlineAt)
    }
    totalTokenizedBytes = stats.tokenizedBytes
    totalMapped += stats.mapped
    totalUnmapped += stats.unmapped
    const pageText = stats.chunks.join('').trim()

    if (!pageText) {
      emptyPages.push(idx + 1)

      return
    }
    segments.push({
      index: idx + 1,
      label: `Page ${String(idx + 1)}`,
      text: pageText,
      charCount: pageText.length,
    })
  })

  if (totalUnmapped >= 10 && totalUnmapped > totalMapped * 0.25) {
    return {
      kind: 'pdf',
      status: 'garbled',
      note: 'This PDF uses fonts without Unicode mapping (/ToUnicode), so extracted characters cannot be decoded reliably. Do not guess its contents.',
      segments: [],
      totalChars: 0,
      truncated: false,
    }
  }

  let partialReason: string | undefined

  if (segments.length > 0 && emptyPages.length > 0) {
    partialReason = `Page(s) ${formatPageRanges(emptyPages)} had no extractable text (possibly scanned images).`
  } else if (truncatedByPages) {
    partialReason = `Stopped after ${String(limits.pdfMaxPages)} pages.`
  }

  return finalizeDocument({
    kind: 'pdf',
    segments,
    truncated: truncatedByPages,
    partialReason,
    maxChars: limits.maxExtractedChars,
    emptyNote:
      'This PDF appears to be scanned or image-only with no extractable text layer. Vision/OCR or runtime inspection is required; do not guess its contents.',
  })
}
