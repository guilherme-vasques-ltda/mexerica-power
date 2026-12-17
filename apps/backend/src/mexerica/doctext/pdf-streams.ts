// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { inflateRawSync, inflateSync } from 'node:zlib'

import { DocExtractError } from './types'

export type PdfStreamLike = {
  filter?: string | string[]
  decodeParms?:
    Record<string, number | undefined> | (Record<string, number | undefined> | undefined)[]
}

function hexNibble(byte: number): number {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10

  return -1
}

function decodeAsciiHex(input: Uint8Array, maxBytes: number): Uint8Array {
  const cap = Math.min(maxBytes, Math.ceil(input.length / 2) + 1)
  const buf = new Uint8Array(cap)
  let outLen = 0
  let hi = -1

  for (const byte of input) {
    if (byte === 0x3e) break
    const nib = hexNibble(byte)

    if (nib < 0) continue
    if (hi < 0) {
      hi = nib
      continue
    }
    if (outLen >= maxBytes) {
      throw new DocExtractError('error', 'PDF ASCIIHexDecode stream exceeds size limit')
    }
    buf[outLen++] = (hi << 4) | nib
    hi = -1
  }
  if (hi >= 0) {
    if (outLen >= maxBytes) {
      throw new DocExtractError('error', 'PDF ASCIIHexDecode stream exceeds size limit')
    }
    buf[outLen++] = hi << 4
  }

  return buf.subarray(0, outLen)
}

function appendBounded(
  state: { buf: Uint8Array; len: number; cap: number },
  byte: number,
  maxBytes: number,
): void {
  if (state.len >= maxBytes) {
    throw new DocExtractError('error', 'PDF ASCII85Decode stream exceeds size limit')
  }
  if (state.len >= state.cap) {
    state.cap = Math.min(maxBytes, Math.max(256, state.cap * 2))
    const next = new Uint8Array(state.cap)

    next.set(state.buf)
    state.buf = next
  }
  state.buf[state.len++] = byte
}

function decodeAscii85(input: Uint8Array, maxBytes: number): Uint8Array {
  const initialCap = Math.min(maxBytes, Math.max(256, input.length))
  const state = { buf: new Uint8Array(initialCap), len: 0, cap: initialCap }
  const group: number[] = []

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!

    if (ch <= 0x20) continue
    if (ch === 0x7e && input[i + 1] === 0x3e) break
    if (ch === 0x7a && group.length === 0) {
      if (state.len + 4 > maxBytes) {
        throw new DocExtractError('error', 'PDF ASCII85Decode stream exceeds size limit')
      }
      for (let z = 0; z < 4; z++) appendBounded(state, 0, maxBytes)
      continue
    }
    if (ch < 0x21 || ch > 0x75) continue
    group.push(ch - 33)
    if (group.length === 5) {
      let val = 0

      for (const d of group) val = val * 85 + d
      if (state.len + 4 > maxBytes) {
        throw new DocExtractError('error', 'PDF ASCII85Decode stream exceeds size limit')
      }
      appendBounded(state, (val >>> 24) & 0xff, maxBytes)
      appendBounded(state, (val >>> 16) & 0xff, maxBytes)
      appendBounded(state, (val >>> 8) & 0xff, maxBytes)
      appendBounded(state, val & 0xff, maxBytes)
      group.length = 0
    }
  }
  if (group.length >= 2) {
    const count = group.length

    while (group.length < 5) group.push(84)
    let val = 0

    for (const d of group) val = val * 85 + d
    for (let j = 0; j < count - 1; j++) {
      appendBounded(state, (val >>> (24 - j * 8)) & 0xff, maxBytes)
    }
  }

  return state.buf.subarray(0, state.len)
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)

  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b

  return c
}

function unfilterPng(
  data: Uint8Array,
  columns: number,
  colors: number,
  bpc: number,
  maxBytes: number,
): Uint8Array {
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8))
  const rowBytes = Math.ceil((columns * colors * bpc) / 8)
  const stride = rowBytes + 1

  if (rowBytes <= 0 || rowBytes > maxBytes) {
    throw new DocExtractError('error', 'PDF PNG predictor columns exceed size limit')
  }
  const rows = Math.floor(data.length / stride)

  if (rows * rowBytes > maxBytes) {
    throw new DocExtractError('error', 'PDF PNG predictor output exceeds size limit')
  }
  const out = new Uint8Array(rows * rowBytes)
  let prevRow = new Uint8Array(rowBytes)

  for (let r = 0; r < rows; r++) {
    const filter = data[r * stride]!
    const rowStart = r * stride + 1
    const curRow = new Uint8Array(rowBytes)

    for (let i = 0; i < rowBytes; i++) {
      const x = data[rowStart + i]!
      const a = i >= bpp ? curRow[i - bpp]! : 0
      const b = prevRow[i]!
      const c = i >= bpp ? prevRow[i - bpp]! : 0

      if (filter === 0) curRow[i] = x
      else if (filter === 1) curRow[i] = (x + a) & 0xff
      else if (filter === 2) curRow[i] = (x + b) & 0xff
      else if (filter === 3) curRow[i] = (x + ((a + b) >>> 1)) & 0xff
      else if (filter === 4) curRow[i] = (x + paethPredictor(a, b, c)) & 0xff
      else curRow[i] = x
    }
    out.set(curRow, r * rowBytes)
    prevRow = curRow
  }

  return out
}

function applyPredictor(
  data: Uint8Array,
  maxBytes: number,
  parms?: Record<string, number | undefined>,
): Uint8Array {
  const predictor = parms?.Predictor ?? 1

  if (predictor <= 1) return data
  const columns = Math.max(1, parms?.Columns ?? 1)
  const colors = Math.max(1, parms?.Colors ?? 1)
  const bpc = Math.max(1, parms?.BitsPerComponent ?? 8)

  if (predictor >= 10) return unfilterPng(data, columns, colors, bpc, maxBytes)
  if (predictor === 2 && bpc === 8) {
    const rowBytes = columns * colors

    if (rowBytes <= 0 || data.length > maxBytes) {
      throw new DocExtractError('error', 'PDF TIFF predictor output exceeds size limit')
    }
    const out = new Uint8Array(data.length)

    for (let i = 0; i < data.length; i++) {
      const inRow = i % rowBytes

      out[i] = inRow < colors ? data[i]! : (data[i]! + out[i - colors]!) & 0xff
    }

    return out
  }

  return data
}

function inflateBounded(data: Uint8Array, maxBytes: number): Uint8Array {
  try {
    return inflateSync(data, { maxOutputLength: maxBytes })
  } catch {
    try {
      return inflateRawSync(data, { maxOutputLength: maxBytes })
    } catch {
      throw new DocExtractError('error', 'PDF FlateDecode stream invalid or exceeds size limit')
    }
  }
}

export function readUintBe(bytes: Uint8Array, offset: number, width: number): number {
  let val = 0

  for (let i = 0; i < width; i++) val = val * 256 + bytes[offset + i]!

  return val
}

export function decodePdfStreamBytes(
  raw: Uint8Array,
  meta: PdfStreamLike,
  maxBytes: number,
): Uint8Array {
  if (raw.byteLength > maxBytes) {
    throw new DocExtractError('error', 'PDF stream input exceeds size limit')
  }
  const filters = meta.filter ? (Array.isArray(meta.filter) ? meta.filter : [meta.filter]) : []
  const parmsList = Array.isArray(meta.decodeParms) ? meta.decodeParms : [meta.decodeParms]
  let current = raw

  for (let i = 0; i < filters.length; i++) {
    const filter = filters[i]!
    const parms = parmsList[i]

    if (filter === 'FlateDecode' || filter === 'Fl') {
      current = applyPredictor(inflateBounded(current, maxBytes), maxBytes, parms)
    } else if (filter === 'ASCIIHexDecode' || filter === 'AHx') {
      current = decodeAsciiHex(current, maxBytes)
    } else if (filter === 'ASCII85Decode' || filter === 'A85') {
      current = decodeAscii85(current, maxBytes)
    } else {
      throw new DocExtractError('error', `Unsupported PDF stream filter: ${filter}`)
    }
    if (current.byteLength > maxBytes) {
      throw new DocExtractError('error', 'PDF decoded stream exceeds size limit')
    }
  }

  return current
}
