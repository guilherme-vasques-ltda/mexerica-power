// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { DocExtractError, checkDeadline } from './types'

export const PDF_MAX_CONTENT_TOKENS = 2_000_000

export type ContentToken =
  | { type: 'op'; value: string }
  | { type: 'num'; value: number }
  | { type: 'name'; value: string }
  | { type: 'bytes'; value: Uint8Array }
  | { type: 'array'; value: ContentToken[] }

function isPdfDelimiter(byte: number): boolean {
  return (
    byte === 0x28 ||
    byte === 0x29 ||
    byte === 0x3c ||
    byte === 0x3e ||
    byte === 0x5b ||
    byte === 0x5d ||
    byte === 0x7b ||
    byte === 0x7d ||
    byte === 0x2f ||
    byte === 0x25
  )
}

function isPdfWhitespace(byte: number): boolean {
  return byte === 0 || byte === 9 || byte === 10 || byte === 12 || byte === 13 || byte === 32
}

function readLiteralString(bytes: Uint8Array, start: number): { value: Uint8Array; next: number } {
  const out: number[] = []
  let depth = 1
  let i = start + 1

  while (i < bytes.length && depth > 0) {
    const b = bytes[i++]!

    if (b === 0x28) {
      depth++
      out.push(b)
    } else if (b === 0x29) {
      depth--
      if (depth > 0) out.push(b)
    } else if (b === 0x5c && i < bytes.length) {
      const esc = bytes[i++]!

      if (esc === 0x6e) out.push(0x0a)
      else if (esc === 0x72) out.push(0x0d)
      else if (esc === 0x74) out.push(0x09)
      else if (esc === 0x62) out.push(0x08)
      else if (esc === 0x66) out.push(0x0c)
      else if (esc === 0x0d) {
        if (bytes[i] === 0x0a) i++
      } else if (esc === 0x0a) {
        // Line continuation.
      } else if (esc >= 0x30 && esc <= 0x37) {
        let oct = esc - 0x30

        for (let k = 0; k < 2 && i < bytes.length && bytes[i]! >= 0x30 && bytes[i]! <= 0x37; k++) {
          oct = oct * 8 + (bytes[i++]! - 0x30)
        }
        out.push(oct & 0xff)
      } else {
        out.push(esc)
      }
    } else {
      out.push(b)
    }
  }

  return { value: Uint8Array.from(out), next: i }
}

function readHexString(bytes: Uint8Array, start: number): { value: Uint8Array; next: number } {
  let i = start + 1
  const hex: number[] = []

  while (i < bytes.length && bytes[i] !== 0x3e) {
    const b = bytes[i++]!

    if ((b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x46) || (b >= 0x61 && b <= 0x66)) {
      hex.push(b)
    }
  }
  if (bytes[i] === 0x3e) i++
  if (hex.length % 2 === 1) hex.push(0x30)
  const out = new Uint8Array(hex.length / 2)

  for (let k = 0; k < hex.length; k += 2) {
    out[k / 2] = Number.parseInt(String.fromCharCode(hex[k]!, hex[k + 1]!), 16)
  }

  return { value: out, next: i }
}

export function tokenizePdfContent(
  bytes: Uint8Array,
  deadlineAt?: number,
  maxTokens = PDF_MAX_CONTENT_TOKENS,
): ContentToken[] {
  const stack: ContentToken[][] = [[]]
  let tokenCount = 0
  const push = (tok: ContentToken) => {
    if (++tokenCount > maxTokens) {
      throw new DocExtractError('error', 'PDF content stream token limit exceeded')
    }
    stack[stack.length - 1]!.push(tok)
  }
  let i = 0
  let steps = 0

  while (i < bytes.length) {
    if (steps++ % 5000 === 0) checkDeadline(deadlineAt)
    const b = bytes[i]!

    if (isPdfWhitespace(b)) {
      i++
      continue
    }
    if (b === 0x25) {
      while (i < bytes.length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++
      continue
    }
    if (b === 0x28) {
      const lit = readLiteralString(bytes, i)

      push({ type: 'bytes', value: lit.value })
      i = lit.next
      continue
    }
    if (b === 0x3c) {
      if (bytes[i + 1] === 0x3c) {
        i += 2
        continue
      }
      const hex = readHexString(bytes, i)

      push({ type: 'bytes', value: hex.value })
      i = hex.next
      continue
    }
    if (b === 0x3e && bytes[i + 1] === 0x3e) {
      i += 2
      continue
    }
    if (b === 0x5b) {
      if (stack.length < 32) stack.push([])
      i++
      continue
    }
    if (b === 0x5d) {
      if (stack.length > 1) push({ type: 'array', value: stack.pop()! })
      i++
      continue
    }
    if (b === 0x2f) {
      i++
      const start = i

      while (i < bytes.length && !isPdfWhitespace(bytes[i]!) && !isPdfDelimiter(bytes[i]!)) i++
      push({
        type: 'name',
        value: Buffer.from(bytes.subarray(start, i)).toString('latin1'),
      })
      continue
    }
    const start = i

    while (i < bytes.length && !isPdfWhitespace(bytes[i]!) && !isPdfDelimiter(bytes[i]!)) i++
    const word = Buffer.from(bytes.subarray(start, i)).toString('latin1')

    if (!word) {
      i++
      continue
    }
    const num = Number(word)

    if (
      (/^[+-]?\d+(?:\.\d+)?$/u.test(word) || /^[+-]?\.\d+$/u.test(word)) &&
      Number.isFinite(num)
    ) {
      push({ type: 'num', value: num })
    } else {
      push({ type: 'op', value: word })
    }
  }

  return stack[0]!
}
