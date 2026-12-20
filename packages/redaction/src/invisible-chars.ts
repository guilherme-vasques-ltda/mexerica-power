// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const DEFAULT_IGNORABLE_RE = /\p{Default_Ignorable_Code_Point}/u
const WHITESPACE_RE = /^\s$/u
const KEYCAP_BASE_RE = /^[0-9#*]$/

function isJoiner(cp: number): boolean {
  return cp === 0x200c || cp === 0x200d
}

function isBmpSelector(cp: number): boolean {
  return cp >= 0xfe00 && cp <= 0xfe0f
}

function isSupplementSelector(cp: number): boolean {
  return cp >= 0xe0100 && cp <= 0xe01ef
}

function isVariationSelector(cp: number): boolean {
  return isBmpSelector(cp) || isSupplementSelector(cp)
}

function isAlwaysInvisible(ch: string, cp: number): boolean {
  if (isJoiner(cp) || isVariationSelector(cp)) return false
  if (cp >= 0xfff9 && cp <= 0xfffb) return true

  return DEFAULT_IGNORABLE_RE.test(ch)
}

function isCandidate(ch: string, cp: number): boolean {
  return isJoiner(cp) || isVariationSelector(cp) || isAlwaysInvisible(ch, cp)
}

function isNonAsciiVisible(ch: string, cp: number): boolean {
  return cp > 0x7f && !WHITESPACE_RE.test(ch) && !isCandidate(ch, cp)
}

function isCjkIdeograph(cp: number): boolean {
  return (
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x3ffff)
  )
}

function hasCandidate(input: string): boolean {
  for (const ch of input) {
    const cp = ch.codePointAt(0)

    if (cp !== undefined && isCandidate(ch, cp)) return true
  }

  return false
}

function nextVisibleChar(chars: string[], from: number): [string, number] | undefined {
  for (let j = from; j < chars.length; j++) {
    const candidate = chars[j]
    const cp = candidate?.codePointAt(0)

    if (candidate !== undefined && cp !== undefined && !isAlwaysInvisible(candidate, cp)) {
      return [candidate, cp]
    }
  }

  return undefined
}

function shouldKeepJoiner(
  chars: string[],
  index: number,
  prevChar: string | undefined,
  prevCp: number | undefined,
): boolean {
  if (prevChar === undefined || prevCp === undefined) return false

  const beforeOk = isNonAsciiVisible(prevChar, prevCp) || isVariationSelector(prevCp)

  if (!beforeOk) return false

  const next = nextVisibleChar(chars, index + 1)

  if (next === undefined) return false

  return isNonAsciiVisible(next[0], next[1])
}

function shouldKeepSelector(
  chars: string[],
  index: number,
  cp: number,
  prevChar: string | undefined,
  prevCp: number | undefined,
): boolean {
  if (prevChar === undefined || prevCp === undefined) return false
  if (WHITESPACE_RE.test(prevChar) || isVariationSelector(prevCp) || isJoiner(prevCp)) {
    return false
  }
  if (prevCp <= 0x7f) {
    const next = nextVisibleChar(chars, index + 1)

    return KEYCAP_BASE_RE.test(prevChar) && (cp === 0xfe0e || cp === 0xfe0f) && next?.[1] === 0x20e3
  }
  if (isSupplementSelector(cp)) return isCjkIdeograph(prevCp)

  return true
}

/**
 * Removes default-ignorable and interlinear-annotation characters used to smuggle
 * hidden instructions (Unicode tags, bidi overrides, fillers, and stray variation
 * selectors) while keeping valid emoji ZWJ sequences, keycaps, CJK IVS, and
 * non-Latin joiners. Subdivision flag tag sequences intentionally collapse to the
 * base black flag emoji.
 */
export function stripInvisibleChars(input: string): string {
  if (!hasCandidate(input)) return input

  const chars = Array.from(input)
  const out: string[] = []
  let prevChar: string | undefined
  let prevCp: number | undefined

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    const cp = ch?.codePointAt(0)

    if (ch === undefined || cp === undefined) continue
    if (isAlwaysInvisible(ch, cp)) continue
    if (isJoiner(cp) && !shouldKeepJoiner(chars, i, prevChar, prevCp)) continue
    if (isVariationSelector(cp) && !shouldKeepSelector(chars, i, cp, prevChar, prevCp)) continue

    out.push(ch)
    prevChar = ch
    prevCp = cp
  }

  return out.join('')
}
