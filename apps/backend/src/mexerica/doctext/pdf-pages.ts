// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { buildFontDecoder } from './pdf-cmap'
import { isPdfDict, isPdfRef, isPdfStream, pdfNameValue } from './pdf-xref'
import { DocExtractError, checkDeadline } from './types'

import type { FontDecoder } from './pdf-cmap'
import type { PdfDict, PdfDocument, PdfVal } from './pdf-xref'

export type PageNode = {
  dict: PdfDict
  resources: PdfDict | null
}

export function mergePdfResources(parent: PdfDict | null, own: PdfDict | null): PdfDict | null {
  if (!parent) return own
  if (!own) return parent
  const merged: PdfDict = new Map(parent)

  for (const [k, v] of own.entries()) merged.set(k, v)

  return merged
}

export function collectPdfPages(
  doc: PdfDocument,
  nodeRef: PdfVal | undefined,
  inheritedRes: PdfDict | null,
  visited: Set<number>,
  out: PageNode[],
  maxPages: number,
  deadlineAt?: number,
): { truncatedByPages: boolean } {
  checkDeadline(deadlineAt)
  if (isPdfRef(nodeRef)) {
    if (visited.has(nodeRef.num)) {
      throw new DocExtractError('error', 'Cycle detected in PDF /Pages tree')
    }
    visited.add(nodeRef.num)
  }
  const node = doc.resolve(nodeRef)

  if (!isPdfDict(node)) return { truncatedByPages: false }
  const resVal = doc.resolve(node.get('Resources'))
  const resources = mergePdfResources(inheritedRes, isPdfDict(resVal) ? resVal : null)
  const type = pdfNameValue(doc.resolve(node.get('Type')))

  if (type === 'Pages' || node.has('Kids')) {
    const kids = doc.resolve(node.get('Kids'))

    if (!Array.isArray(kids)) return { truncatedByPages: false }
    for (const kid of kids) {
      if (out.length >= maxPages) return { truncatedByPages: true }
      const sub = collectPdfPages(doc, kid, resources, visited, out, maxPages, deadlineAt)

      if (sub.truncatedByPages) return sub
    }

    return { truncatedByPages: false }
  }
  if (type === 'Page' || node.has('Contents')) {
    if (out.length >= maxPages) return { truncatedByPages: true }
    out.push({ dict: node, resources })
  }

  return { truncatedByPages: false }
}

export function fontDecodersForResources(
  doc: PdfDocument,
  resources: PdfDict | null,
): Map<string, FontDecoder> {
  const decoders = new Map<string, FontDecoder>()

  if (!resources) return decoders
  const fonts = doc.resolve(resources.get('Font'))

  if (!isPdfDict(fonts)) return decoders
  for (const [name, fontRef] of fonts.entries()) {
    const fontDict = doc.resolve(fontRef)

    if (isPdfDict(fontDict)) decoders.set(name, buildFontDecoder(fontDict, doc))
  }

  return decoders
}

export function readPageContentBytes(
  doc: PdfDocument,
  contentsVal: PdfVal | undefined,
): Uint8Array[] {
  const resolved = doc.resolve(contentsVal)

  if (isPdfStream(resolved)) return [doc.decodeStream(resolved)]
  if (Array.isArray(resolved)) {
    const list: Uint8Array[] = []

    for (const item of resolved) {
      const stm = doc.resolve(item)

      if (isPdfStream(stm)) list.push(doc.decodeStream(stm))
    }

    return list
  }

  return []
}

export function defaultPdfFontDecoder(raw: Uint8Array): {
  text: string
  mapped: number
  unmapped: number
} {
  let text = ''
  let mapped = 0

  for (const b of raw) {
    if (b >= 0x20 && b <= 0x7e) {
      text += String.fromCharCode(b)
      mapped++
    }
  }

  return { text, mapped, unmapped: 0 }
}
