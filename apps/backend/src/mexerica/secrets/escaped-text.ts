// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// The escapes JSON writes for breaks, tabs and control characters, and terminal colours. All of
// them can end in a letter, which glues itself to the token that comes right after.
const ESCAPE = /(?:[^\P{Cc}\s]|\\u001[Bb])\[[\d;?]{0,32}[A-Za-z]|\\(?:[bfnrt]|u[\dA-Fa-f]{4})/gu

// An address inside another one is escaped twice: `%3D` becomes `%253D`. The `Be`
// of a Bearer value right after an escaped `%` is not part of the escape.
const PERCENT_ESCAPE = /%(?:25(?!bearer))?[0-9a-f]{2}/gi

/** `text` with each percent escape of a URL (`%3D`) as spaces, for the same reason and as long. */
export const percentAsSpace = (text: string) =>
  text.replace(PERCENT_ESCAPE, (escape) => ' '.repeat(escape.length))

/** Where a token may begin: at a word boundary or right after one of those escapes. */
export const KEY_EDGE = String.raw`(?:\b|(?<=\\(?:[bfnrt]|u[\dA-Fa-f]{4})|\[[\d;?]{0,32}[A-Za-z]))`

/** `text` with each escape as blank space of the same length, so every offset still holds. */
export function escapesAsSpace(text: string): string {
  return text.replace(ESCAPE, (escape) => (escape === '\\t' ? '\t' : '\n').repeat(escape.length))
}
