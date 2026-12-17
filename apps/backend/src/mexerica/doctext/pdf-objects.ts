// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { DocExtractError } from './types'

export type PdfRef = { kind: 'ref'; num: number; gen: number }
export type PdfName = { kind: 'name'; value: string }
export type PdfDict = Map<string, PdfVal>
export type PdfStream = { kind: 'stream'; dict: PdfDict; raw: Uint8Array }
export type PdfVal =
  null | boolean | number | string | PdfName | PdfRef | PdfVal[] | PdfDict | PdfStream

export function isPdfDict(v: PdfVal | undefined): v is PdfDict {
  return v instanceof Map
}

export function isPdfStream(v: PdfVal | undefined): v is PdfStream {
  return typeof v === 'object' && v !== null && 'kind' in v && v.kind === 'stream'
}

export function isPdfRef(v: PdfVal | undefined): v is PdfRef {
  return typeof v === 'object' && v !== null && 'kind' in v && v.kind === 'ref'
}

export function pdfNameValue(v: PdfVal | undefined): string | undefined {
  return typeof v === 'object' && v !== null && 'kind' in v && v.kind === 'name'
    ? v.value
    : undefined
}

export function isPdfWs(b: number): boolean {
  return b === 0 || b === 9 || b === 10 || b === 12 || b === 13 || b === 32
}

function isPdfDelim(b: number): boolean {
  return (
    b === 0x28 ||
    b === 0x29 ||
    b === 0x3c ||
    b === 0x3e ||
    b === 0x5b ||
    b === 0x5d ||
    b === 0x7b ||
    b === 0x7d ||
    b === 0x2f ||
    b === 0x25
  )
}

export function skipPdfWs(buf: Uint8Array, pos: number): number {
  let i = pos

  while (i < buf.length) {
    if (isPdfWs(buf[i]!)) {
      i++
    } else if (buf[i] === 0x25) {
      while (i < buf.length && buf[i] !== 0x0a && buf[i] !== 0x0d) i++
    } else {
      break
    }
  }

  return i
}

export function readPdfWord(buf: Uint8Array, pos: number): { word: string; next: number } {
  let i = pos

  while (i < buf.length && !isPdfWs(buf[i]!) && !isPdfDelim(buf[i]!)) i++

  return { word: Buffer.from(buf.subarray(pos, i)).toString('latin1'), next: i }
}

function readLiteralStr(buf: Uint8Array, pos: number): { val: string; next: number } {
  const out: number[] = []
  let depth = 1
  let i = pos + 1

  while (i < buf.length && depth > 0) {
    const b = buf[i++]!

    if (b === 0x28) {
      depth++
      out.push(b)
    } else if (b === 0x29) {
      depth--
      if (depth > 0) out.push(b)
    } else if (b === 0x5c && i < buf.length) {
      out.push(buf[i++]!)
    } else {
      out.push(b)
    }
  }

  return { val: Buffer.from(out).toString('latin1'), next: i }
}

function readHexStr(buf: Uint8Array, pos: number): { val: string; next: number } {
  let i = pos + 1
  const out: number[] = []
  let hi = -1

  while (i < buf.length && buf[i] !== 0x3e) {
    const b = buf[i++]!
    const d =
      b >= 0x30 && b <= 0x39
        ? b - 0x30
        : b >= 0x41 && b <= 0x46
          ? b - 55
          : b >= 0x61 && b <= 0x66
            ? b - 87
            : -1

    if (d < 0) continue
    if (hi < 0) {
      hi = d
    } else {
      out.push((hi << 4) | d)
      hi = -1
    }
  }
  if (hi >= 0) out.push(hi << 4)
  if (buf[i] === 0x3e) i++

  return { val: Buffer.from(out).toString('latin1'), next: i }
}

export function parsePdfVal(
  buf: Uint8Array,
  start: number,
  depth = 0,
): { val: PdfVal; next: number } {
  if (depth > 40) throw new DocExtractError('error', 'PDF object nesting depth exceeded')
  const i = skipPdfWs(buf, start)

  if (i >= buf.length) return { val: null, next: i }
  const b = buf[i]!

  if (b === 0x3c && buf[i + 1] === 0x3c) {
    const dict: PdfDict = new Map()
    let cur = skipPdfWs(buf, i + 2)

    while (cur < buf.length) {
      if (buf[cur] === 0x3e && buf[cur + 1] === 0x3e) {
        cur += 2
        break
      }
      const keyRes = parsePdfVal(buf, cur, depth + 1)
      const key = pdfNameValue(keyRes.val)

      if (!key) break
      const valRes = parsePdfVal(buf, keyRes.next, depth + 1)

      dict.set(key, valRes.val)
      cur = skipPdfWs(buf, valRes.next)
    }
    const afterDict = skipPdfWs(buf, cur)

    if (Buffer.from(buf.subarray(afterDict, afterDict + 6)).toString('latin1') === 'stream') {
      let rawStart = afterDict + 6

      if (buf[rawStart] === 0x0d && buf[rawStart + 1] === 0x0a) rawStart += 2
      else if (buf[rawStart] === 0x0a || buf[rawStart] === 0x0d) rawStart += 1
      const lenVal = dict.get('Length')
      let rawEnd: number

      if (
        typeof lenVal === 'number' &&
        Number.isInteger(lenVal) &&
        lenVal >= 0 &&
        rawStart + lenVal <= buf.length
      ) {
        rawEnd = rawStart + lenVal
      } else {
        const view = Buffer.isBuffer(buf)
          ? buf
          : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
        const foundEnd = view.indexOf('endstream', rawStart)

        rawEnd = foundEnd < 0 ? buf.length : foundEnd
      }

      return {
        val: { kind: 'stream', dict, raw: buf.subarray(rawStart, rawEnd) },
        next: rawEnd + 9,
      }
    }

    return { val: dict, next: cur }
  }
  if (b === 0x5b) {
    const arr: PdfVal[] = []
    let cur = skipPdfWs(buf, i + 1)

    while (cur < buf.length && buf[cur] !== 0x5d) {
      const item = parsePdfVal(buf, cur, depth + 1)

      arr.push(item.val)
      cur = skipPdfWs(buf, item.next)
    }
    if (buf[cur] === 0x5d) cur++

    return { val: arr, next: cur }
  }
  if (b === 0x2f) {
    const w = readPdfWord(buf, i + 1)

    return { val: { kind: 'name', value: w.word }, next: w.next }
  }
  if (b === 0x28) return readLiteralStr(buf, i)
  if (b === 0x3c) return readHexStr(buf, i)

  const w = readPdfWord(buf, i)

  if (!w.word) return { val: null, next: i + 1 }
  if (w.word === 'true') return { val: true, next: w.next }
  if (w.word === 'false') return { val: false, next: w.next }
  if (w.word === 'null') return { val: null, next: w.next }
  if (/^\d+$/u.test(w.word)) {
    const genW = readPdfWord(buf, skipPdfWs(buf, w.next))

    if (/^\d+$/u.test(genW.word)) {
      const rW = readPdfWord(buf, skipPdfWs(buf, genW.next))

      if (rW.word === 'R') {
        return { val: { kind: 'ref', num: Number(w.word), gen: Number(genW.word) }, next: rW.next }
      }
    }
  }
  const n = Number(w.word)

  if (
    (/^[+-]?\d+(?:\.\d+)?$/u.test(w.word) || /^[+-]?\.\d+$/u.test(w.word)) &&
    Number.isFinite(n)
  ) {
    return { val: n, next: w.next }
  }

  return { val: w.word, next: w.next }
}
