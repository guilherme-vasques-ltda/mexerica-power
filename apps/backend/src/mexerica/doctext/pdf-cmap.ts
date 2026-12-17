// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { buildPdfBaseTable } from './pdf-encodings'
import { resolvePdfGlyphName } from './pdf-glyphs'
import { isPdfDict, isPdfStream, pdfNameValue } from './pdf-xref'

import type { PdfDict, PdfDocument, PdfVal } from './pdf-xref'

function chunkedFromCharCode(units: readonly number[]): string {
  let out = ''

  for (let i = 0; i < units.length; i += 4096) {
    out += String.fromCharCode(...units.slice(i, i + 4096))
  }

  return out
}

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/gu, '')

  if (!clean) return ''
  const padded = clean.length % 2 === 1 ? `0${clean}` : clean
  const units: number[] = []

  for (let i = 0; i + 3 < padded.length; i += 4) {
    units.push(Number.parseInt(padded.slice(i, i + 4), 16))
  }
  if (units.length === 0 && padded.length >= 2) {
    return String.fromCodePoint(Number.parseInt(padded.slice(0, 2), 16))
  }

  return chunkedFromCharCode(units)
}

function extractCMapBlocks(text: string, startTag: string, endTag: string): string[] {
  const blocks: string[] = []
  let pos = 0

  while (pos < text.length) {
    const start = text.indexOf(startTag, pos)

    if (start < 0) break
    const bodyStart = start + startTag.length
    const end = text.indexOf(endTag, bodyStart)

    if (end < 0) break
    blocks.push(text.slice(bodyStart, end))
    pos = end + endTag.length
  }

  return blocks
}

type ToUnicodeMap = {
  codeBytes: 1 | 2
  map: Map<number, string>
}

export function parseToUnicodeCMap(bytes: Uint8Array): ToUnicodeMap {
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = buf.toString('latin1')
  const map = new Map<number, string>()
  let codeBytes: 1 | 2 = 1

  for (const cs of extractCMapBlocks(text, 'begincodespacerange', 'endcodespacerange')) {
    for (const hex of cs.matchAll(/<([0-9A-Fa-f]+)>/gu)) {
      if (hex[1]!.length >= 4) codeBytes = 2
    }
  }
  for (const body of extractCMapBlocks(text, 'beginbfchar', 'endbfchar')) {
    for (const line of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/gu)) {
      if (line[1]!.length >= 4) codeBytes = 2
      map.set(Number.parseInt(line[1]!, 16), decodeUtf16BeHex(line[2]!))
    }
  }
  for (const body of extractCMapBlocks(text, 'beginbfrange', 'endbfrange')) {
    for (const m of body.matchAll(/<([0-9A-Fa-f]+)>\s{0,8}<([0-9A-Fa-f]+)>\s{0,8}\[([^\]]+)\]/gu)) {
      if (m[1]!.length >= 4) codeBytes = 2
      const start = Number.parseInt(m[1]!, 16)
      const end = Number.parseInt(m[2]!, 16)
      let idx = 0

      for (const dst of m[3]!.matchAll(/<([0-9A-Fa-f]+)>/gu)) {
        if (start + idx > end) break
        map.set(start + idx, decodeUtf16BeHex(dst[1]!))
        idx++
      }
    }
    for (const m of body.matchAll(
      /<([0-9A-Fa-f]+)>\s{0,8}<([0-9A-Fa-f]+)>\s{0,8}<([0-9A-Fa-f]+)>/gu,
    )) {
      if (m[1]!.length >= 4) codeBytes = 2
      const start = Number.parseInt(m[1]!, 16)
      const end = Number.parseInt(m[2]!, 16)
      const baseText = decodeUtf16BeHex(m[3]!)

      if (baseText.length === 1 && end - start <= 4096) {
        const baseCp = baseText.codePointAt(0)!

        for (let c = start; c <= end; c++) map.set(c, String.fromCodePoint(baseCp + (c - start)))
      }
    }
  }

  return { codeBytes, map }
}

export type FontDecodeResult = { text: string; mapped: number; unmapped: number }
export type FontDecoder = (raw: Uint8Array) => FontDecodeResult

const UTF16_CJK_ENCODINGS = new Set([
  'UniGB-UCS2-H',
  'UniGB-UCS2-V',
  'UniGB-UTF16-H',
  'UniGB-UTF16-V',
  'UniCNS-UCS2-H',
  'UniCNS-UCS2-V',
  'UniCNS-UTF16-H',
  'UniCNS-UTF16-V',
  'UniJIS-UCS2-H',
  'UniJIS-UCS2-V',
  'UniJIS-UTF16-H',
  'UniJIS-UTF16-V',
  'UniKS-UCS2-H',
  'UniKS-UCS2-V',
  'UniKS-UTF16-H',
  'UniKS-UTF16-V',
])

export function buildFontDecoder(fontDict: PdfDict, doc: PdfDocument): FontDecoder {
  const toUnicodeObj = doc.resolve(fontDict.get('ToUnicode'))

  if (isPdfStream(toUnicodeObj)) {
    const cmap = parseToUnicodeCMap(doc.decodeStream(toUnicodeObj))

    return (raw) => {
      let text = ''
      let mapped = 0
      let unmapped = 0
      const step = cmap.codeBytes

      for (let i = 0; i + step <= raw.length; i += step) {
        const code = step === 2 ? (raw[i]! << 8) | raw[i + 1]! : raw[i]!
        const ch = cmap.map.get(code)

        if (ch !== undefined) {
          text += ch
          mapped++
        } else {
          text += '\uFFFD'
          unmapped++
        }
      }

      return { text, mapped, unmapped }
    }
  }

  const encObj = doc.resolve(fontDict.get('Encoding'))
  const encName = pdfNameValue(encObj)
  const subtype = pdfNameValue(fontDict.get('Subtype'))

  if (encName && UTF16_CJK_ENCODINGS.has(encName)) {
    return (raw) => {
      const units: number[] = []

      for (let i = 0; i + 1 < raw.length; i += 2) units.push((raw[i]! << 8) | raw[i + 1]!)
      const text = chunkedFromCharCode(units)

      return { text, mapped: units.length, unmapped: 0 }
    }
  }
  if (subtype === 'Type0' || encName === 'Identity-H' || encName === 'Identity-V') {
    return (raw) => {
      const glyphs = Math.max(1, Math.floor(raw.length / 2))

      return { text: '\uFFFD'.repeat(glyphs), mapped: 0, unmapped: glyphs }
    }
  }

  let baseName = encName

  if (isPdfDict(encObj)) {
    baseName = pdfNameValue(doc.resolve(encObj.get('BaseEncoding')))
  }
  const table = buildPdfBaseTable(baseName)

  if (isPdfDict(encObj)) {
    const diffs = doc.resolve(encObj.get('Differences')) as PdfVal[] | undefined

    if (Array.isArray(diffs)) {
      let code = 0

      for (const item of diffs) {
        if (typeof item === 'number') {
          code = item
        } else {
          const gName = pdfNameValue(item)

          if (gName && code >= 0 && code < 256) {
            table[code] = resolvePdfGlyphName(gName)
            code++
          }
        }
      }
    }
  }

  return (raw) => {
    let text = ''
    let mapped = 0
    let unmapped = 0

    for (const byte of raw) {
      const ch = table[byte]

      if (ch) {
        text += ch
        mapped++
      } else if (byte !== 0) {
        unmapped++
      }
    }

    return { text, mapped, unmapped }
  }
}
