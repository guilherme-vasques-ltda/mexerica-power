// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// The escapes JSON writes for breaks, tabs and control characters, and terminal colours. All of
// them can end in a letter, which glues itself to the token that comes right after.
const ESCAPE = /(?:[^\P{Cc}\s]|\\u001[Bb])\[[\d;?]{0,32}[A-Za-z]|\\(?:[bfnrt]|u[\dA-Fa-f]{4})/gu

/** Where a token may begin: at a word boundary or right after one of those escapes. */
export const KEY_EDGE = String.raw`(?:\b|(?<=\\(?:[bfnrt]|u[\dA-Fa-f]{4})|\[[\d;?]{0,32}[A-Za-z]))`

/** `text` with each escape as blank space of the same length, so every offset still holds. */
export function escapesAsSpace(text: string): string {
  return text.replace(ESCAPE, (escape) => (escape === '\\t' ? '\t' : '\n').repeat(escape.length))
}
