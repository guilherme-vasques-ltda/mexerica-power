// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isPdfDict,
  isPdfRef,
  isPdfStream,
  parsePdfVal,
  pdfNameValue,
  readPdfWord,
  skipPdfWs,
} from './pdf-objects'
import { decodePdfStreamBytes } from './pdf-streams'
import { DEFAULT_DOC_LIMITS, DocExtractError, checkDeadline } from './types'

import type { PdfDict, PdfStream, PdfVal } from './pdf-objects'
import type { PdfStreamLike } from './pdf-streams'
import type { DocLimits } from './types'

export type { PdfDict, PdfName, PdfRef, PdfStream, PdfVal } from './pdf-objects'
export { isPdfDict, isPdfRef, isPdfStream, pdfNameValue } from './pdf-objects'

export type PdfDocument = {
  trailer: PdfDict
  resolve: (v: PdfVal | undefined, depth?: number) => PdfVal | undefined
  decodeStream: (stream: PdfStream) => Uint8Array
}

function streamMetaFromDict(
  dict: PdfDict,
  resolve: (v: PdfVal | undefined) => PdfVal | undefined,
): PdfStreamLike {
  const f = resolve(dict.get('Filter'))
  const dp = resolve(dict.get('DecodeParms'))
  const filter = Array.isArray(f)
    ? f.map((x) => pdfNameValue(x) ?? '').filter(Boolean)
    : pdfNameValue(f)
  const toParms = (v: PdfVal | undefined): Record<string, number | undefined> | undefined => {
    if (!isPdfDict(v)) return undefined

    return {
      Predictor:
        typeof v.get('Predictor') === 'number' ? (v.get('Predictor') as number) : undefined,
      Columns: typeof v.get('Columns') === 'number' ? (v.get('Columns') as number) : undefined,
      Colors: typeof v.get('Colors') === 'number' ? (v.get('Colors') as number) : undefined,
      BitsPerComponent:
        typeof v.get('BitsPerComponent') === 'number'
          ? (v.get('BitsPerComponent') as number)
          : undefined,
    }
  }

  return {
    filter,
    decodeParms: Array.isArray(dp) ? dp.map((x) => toParms(resolve(x))) : toParms(dp),
  }
}

function readUintBe(bytes: Uint8Array, offset: number, width: number): number {
  let val = 0

  for (let i = 0; i < width; i++) val = val * 256 + bytes[offset + i]!

  return val
}

type XrefEntry = { type: 1; offset: number } | { type: 2; stm: number; idx: number }

export function openPdfDocument(
  rawBytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): PdfDocument {
  const buf = Buffer.isBuffer(rawBytes)
    ? rawBytes
    : Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength)
  const pdfStart = Math.max(0, buf.subarray(0, 1024).indexOf('%PDF-'))
  const bytes = pdfStart > 0 ? buf.subarray(pdfStart) : buf
  const xrefEntries = new Map<number, XrefEntry>()
  const objCache = new Map<number, PdfVal>()
  const objStmLoaded = new Set<number>()

  const resolve = (val: PdfVal | undefined, depth = 0): PdfVal | undefined => {
    if (depth > 32) throw new DocExtractError('error', 'PDF reference recursion limit exceeded')
    if (!isPdfRef(val)) return val
    if (objCache.has(val.num)) return objCache.get(val.num)
    const entry = xrefEntries.get(val.num)
    let resolved: PdfVal | undefined

    if (entry?.type === 1) {
      if (entry.offset >= 0 && entry.offset < bytes.length) {
        const objHeader = readPdfWord(bytes, skipPdfWs(bytes, entry.offset))
        const genW = readPdfWord(bytes, skipPdfWs(bytes, objHeader.next))
        const objKw = readPdfWord(bytes, skipPdfWs(bytes, genW.next))

        if (objKw.word === 'obj') {
          resolved = parsePdfVal(bytes, objKw.next).val
          objCache.set(val.num, resolved)
        }
      }
    } else if (entry) {
      if (!objStmLoaded.has(entry.stm)) {
        objStmLoaded.add(entry.stm)
        const stmObj = resolve({ kind: 'ref', num: entry.stm, gen: 0 }, depth + 1)

        if (isPdfStream(stmObj)) {
          const n = Number(stmObj.dict.get('N') ?? 0)
          const first = Number(stmObj.dict.get('First') ?? 0)
          const decoded = decodePdfStreamBytes(
            stmObj.raw,
            streamMetaFromDict(stmObj.dict, (v) => resolve(v, depth + 1)),
            limits.pdfMaxStreamBytes,
          )
          const pairs: { num: number; off: number }[] = []
          let cur = 0

          for (let k = 0; k < n && cur < first; k++) {
            const numTok = parsePdfVal(decoded, cur)
            const offTok = parsePdfVal(decoded, numTok.next)

            if (typeof numTok.val === 'number' && typeof offTok.val === 'number') {
              pairs.push({ num: numTok.val, off: first + offTok.val })
            }
            cur = offTok.next
          }
          for (const p of pairs) {
            if (!objCache.has(p.num) && p.off >= first && p.off < decoded.length) {
              objCache.set(p.num, parsePdfVal(decoded, p.off).val)
            }
          }
        }
      }
      resolved = objCache.get(val.num)
    }

    return resolved
  }

  const tailText = bytes.subarray(Math.max(0, bytes.length - 4096)).toString('latin1')
  let startXref = -1

  for (const m of tailText.matchAll(/startxref\s+(\d+)/gu)) startXref = Number(m[1])
  if (startXref < 0 || startXref >= bytes.length) {
    throw new DocExtractError('error', 'Missing or invalid PDF startxref')
  }

  let primaryTrailer: PdfDict | null = null
  const visitedXref = new Set<number>()
  let nextOffset: number | null = startXref

  while (nextOffset !== null && !visitedXref.has(nextOffset)) {
    checkDeadline(deadlineAt)
    visitedXref.add(nextOffset)
    const pos = skipPdfWs(bytes, nextOffset)

    if (bytes.subarray(pos, pos + 4).toString('latin1') === 'xref') {
      let cur = skipPdfWs(bytes, pos + 4)

      while (cur < bytes.length) {
        const w1 = readPdfWord(bytes, cur)

        if (w1.word === 'trailer') {
          const tr = parsePdfVal(bytes, w1.next)

          if (!isPdfDict(tr.val)) throw new DocExtractError('error', 'Invalid PDF trailer')
          if (!primaryTrailer) primaryTrailer = tr.val
          const prev = tr.val.get('Prev')

          nextOffset = typeof prev === 'number' ? prev : null
          break
        }
        const w2 = readPdfWord(bytes, skipPdfWs(bytes, w1.next))
        const startNum = Number(w1.word)
        const count = Number(w2.word)

        cur = skipPdfWs(bytes, w2.next)
        for (let k = 0; k < count; k++) {
          const off = Number(bytes.subarray(cur, cur + 10).toString('latin1'))

          if (bytes[cur + 17] === 0x6e && !xrefEntries.has(startNum + k)) {
            xrefEntries.set(startNum + k, { type: 1, offset: off })
          }
          cur += 20
        }
      }
      continue
    }

    const objNumW = readPdfWord(bytes, pos)
    const genW = readPdfWord(bytes, skipPdfWs(bytes, objNumW.next))
    const kwW = readPdfWord(bytes, skipPdfWs(bytes, genW.next))

    if (kwW.word !== 'obj') break
    const stmRes = parsePdfVal(bytes, kwW.next)

    if (!isPdfStream(stmRes.val)) break
    const dict = stmRes.val.dict

    if (!primaryTrailer) primaryTrailer = dict
    const wArr = (dict.get('W') as PdfVal[] | undefined)?.map((x) => Number(x)) ?? []

    if (wArr.length !== 3) throw new DocExtractError('error', 'Invalid PDF XRef /W array')
    const [w0, w1, w2] = [wArr[0]!, wArr[1]!, wArr[2]!]
    const stride = w0 + w1 + w2
    const idxRaw = dict.get('Index') as PdfVal[] | undefined
    const ranges: [number, number][] = idxRaw
      ? Array.from({ length: Math.floor(idxRaw.length / 2) }, (_, idx) => [
          Number(idxRaw[idx * 2]),
          Number(idxRaw[idx * 2 + 1]),
        ])
      : [[0, Number(dict.get('Size') ?? 0)]]
    const decoded = decodePdfStreamBytes(
      stmRes.val.raw,
      streamMetaFromDict(dict, (v) => resolve(v)),
      limits.pdfMaxStreamBytes,
    )
    let cursor = 0

    for (const [startObj, count] of ranges) {
      for (let k = 0; k < count && cursor + stride <= decoded.length; k++) {
        const type = w0 === 0 ? 1 : readUintBe(decoded, cursor, w0)
        const f1 = readUintBe(decoded, cursor + w0, w1)
        const f2 = readUintBe(decoded, cursor + w0 + w1, w2)
        const objNum = startObj + k

        if (!xrefEntries.has(objNum)) {
          if (type === 1) xrefEntries.set(objNum, { type: 1, offset: f1 })
          else if (type === 2) xrefEntries.set(objNum, { type: 2, stm: f1, idx: f2 })
        }
        cursor += stride
      }
    }
    const prev = dict.get('Prev')

    nextOffset = typeof prev === 'number' ? prev : null
  }

  if (!primaryTrailer) throw new DocExtractError('error', 'Missing PDF trailer')
  if (primaryTrailer.has('Encrypt')) {
    throw new DocExtractError(
      'encrypted',
      'This PDF is encrypted or password-protected and cannot be read directly.',
    )
  }

  return {
    trailer: primaryTrailer,
    resolve,
    decodeStream: (stream) =>
      decodePdfStreamBytes(
        stream.raw,
        streamMetaFromDict(stream.dict, (v) => resolve(v)),
        limits.pdfMaxStreamBytes,
      ),
  }
}
