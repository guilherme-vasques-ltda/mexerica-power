// What the management area shows of a person by default: enough to tell accounts apart, never the
// full address or name. Masked on the server, so the full value never reaches the panel.

const BULLETS = '•••'
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' })

const first = (text: string) =>
  graphemes.segment(text)[Symbol.iterator]().next().value?.segment ?? ''

const maskPart = (part: string) => (part ? `${first(part)}${BULLETS}` : '')

/** `ana.silva@example.com` -> `a•••@e•••.com`; anything that is not an address -> `•••`. */
export function maskEmail(email: string | undefined): string {
  const value = (email ?? '').trim()
  const at = value.lastIndexOf('@')

  if (at <= 0 || at === value.length - 1) return BULLETS
  const domain = value.slice(at + 1)
  const dot = domain.lastIndexOf('.')
  const host = dot > 0 ? domain.slice(0, dot) : domain
  const suffix = dot > 0 ? domain.slice(dot) : ''

  return `${maskPart(value.slice(0, at))}@${maskPart(host)}${suffix}`
}

/** `Ana Maria Silva` -> `A. S.`; empty -> empty. */
export function maskName(name: string | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  const initials = words.length > 1 ? [words[0], words.at(-1)] : words

  return initials.map((word = '') => `${first(word).toLocaleUpperCase()}.`).join(' ')
}
