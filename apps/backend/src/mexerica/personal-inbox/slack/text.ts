// Slack's timestamps and message markup.
const MENTION = /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/gu
const EXCERPT_MAX = 140

export const mentionedIds = (text: string) => [
  ...new Set([...text.matchAll(MENTION)].map((match) => match[1]!)),
]

/**
 * A `ts` as whole microseconds. Built from the two halves of the string: as one decimal number it
 * would be rounded. An exact integer until the year 2255.
 */
export function versionOf(ts: string): number | null {
  const match = /^(\d{1,10})\.(\d{1,6})$/u.exec(ts)

  return match ? Number(match[1]) * 1_000_000 + Number(match[2]!.padEnd(6, '0')) : null
}

export const timeOf = (version: number) => new Date(Math.floor(version / 1000)).toISOString()

/** The message as a person reads it. */
export function plainText(text: string, nameOf: (userId: string) => string | undefined): string {
  return text
    .replace(MENTION, (_, id: string) => `@${nameOf(id) ?? '…'}`)
    .replace(/<#[A-Z0-9]+\|([^>]*)>/gu, '#$1')
    .replace(/<!(channel|here|everyone)(?:\|[^>]*)?>/gu, '@$1')
    .replace(/<![^>|]*\|([^>]*)>/gu, '$1')
    .replace(/<(?:https?:|mailto:)[^>|]*\|([^>]*)>/gu, '$1')
    .replace(/<((?:https?:|mailto:)[^>]*)>/gu, '$1')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&')
}

export function excerptOf(text: string, nameOf: (userId: string) => string | undefined): string {
  const line = plainText(text, nameOf).replace(/\s+/gu, ' ').trim()

  return line.length > EXCERPT_MAX ? `${line.slice(0, EXCERPT_MAX - 1)}…` : line
}
