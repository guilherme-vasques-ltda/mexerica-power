// Safe names for the deliverables ZIP (MEP-1298), shared by the page that builds the ZIP and by
// main, which saves it: one name segment that works on macOS, Windows and Linux.
export const ZIP_LIMITS = {
  maxItems: 200,
  maxBytes: 50 * 1024 * 1024,
  maxNameLength: 120,
  maxNameBytes: 255,
  folderDepth: 3,
} as const

export const UNTITLED_FALLBACK = 'sem-titulo'
export const FORBIDDEN = /[<>:"/\\|?*\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u
export const SLASH_LOOKALIKES = /[\u2044\u2215\u2216\u29F8\u29F9]/u
export const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?=\.|$)/iu
const encoder = new TextEncoder()

const unsafe = (char: string) =>
  FORBIDDEN.test(char) || SLASH_LOOKALIKES.test(char) || FORBIDDEN.test(char.normalize('NFKC'))

/** Whole code points only, within both the character and the UTF-8 byte limit. */
export function clipName(value: string, maxChars: number, maxBytes: number): string {
  let out = ''
  let chars = 0
  let bytes = 0

  for (const char of value) {
    const size = encoder.encode(char).length

    if (chars + 1 > maxChars || bytes + size > maxBytes) break
    out += char
    chars += 1
    bytes += size
  }

  return out
}

export function stripTrailing(value: string, chars: string): string {
  let end = value.length

  while (end > 0 && chars.includes(value[end - 1] ?? '')) end -= 1

  return value.slice(0, end)
}

const dotLike = (char: string) => /^\.+$/u.test(char.normalize('NFKC'))

function stripLeadingDots(value: string): string {
  let start = 0

  while (start < value.length && dotLike(value[start] ?? '')) start += 1

  return value.slice(start)
}

export function cleanNamePart(
  raw: string,
  maxChars: number,
  maxBytes: number,
  fallback: string,
): string {
  const filtered = Array.from(raw.normalize('NFC'))
    .filter((char) => !unsafe(char))
    .join('')
    .trim()
  let name = stripTrailing(stripLeadingDots(filtered), '. ').trim()

  if (RESERVED.test(name)) name = `_${name}`
  name = stripTrailing(clipName(name, maxChars, maxBytes), '. ').trim()

  return name || fallback
}

/** A safe single-segment filename on macOS, Windows and Linux that always ends in `extension`. */
export function safeFileName(
  name: string,
  extension: string,
  fallback = UNTITLED_FALLBACK,
): string {
  const stem =
    extension && name.toLowerCase().endsWith(extension) ? name.slice(0, -extension.length) : name

  return `${cleanNamePart(
    stem,
    ZIP_LIMITS.maxNameLength - extension.length,
    ZIP_LIMITS.maxNameBytes - encoder.encode(extension).length,
    fallback,
  )}${extension}`
}
