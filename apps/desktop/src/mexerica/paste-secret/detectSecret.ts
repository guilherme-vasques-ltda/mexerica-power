// Spots a key, token or password in a message before it is sent, on this computer only:
// the text goes nowhere. A match only asks; the person can always send it as it is.

export type DetectedSecret = { value: string; suggestedName: string }

// Known key shapes, with the name a Vault item for each would get.
const KNOWN: readonly { pattern: RegExp; name: string }[] = [
  {
    pattern:
      /-----BEGIN [A-Z ]{0,32}PRIVATE KEY(?: BLOCK)?-----[\s\S]{1,16384}?-----END [A-Z ]{0,32}PRIVATE KEY(?: BLOCK)?-----/,
    name: 'PRIVATE_KEY',
  },
  { pattern: /\bsk-ant-[A-Za-z0-9_-]{20,200}/, name: 'ANTHROPIC_API_KEY' },
  { pattern: /\bsk-[A-Za-z0-9_-]{20,200}/, name: 'OPENAI_API_KEY' },
  { pattern: /\bgithub_pat_\w{40,120}/, name: 'GITHUB_TOKEN' },
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{30,80}/, name: 'GITHUB_TOKEN' },
  { pattern: /\bglpat-[A-Za-z0-9_-]{20,80}/, name: 'GITLAB_TOKEN' },
  { pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,200}/, name: 'SLACK_TOKEN' },
  { pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, name: 'AWS_ACCESS_KEY_ID' },
  { pattern: /\bAIza[0-9A-Za-z_-]{35}/, name: 'GOOGLE_API_KEY' },
  { pattern: /\bhf_[A-Za-z0-9]{30,80}/, name: 'HUGGINGFACE_TOKEN' },
  {
    pattern: /\beyJ[A-Za-z0-9_-]{5,2048}\.eyJ[A-Za-z0-9_-]{5,4096}\.[A-Za-z0-9_-]{10,4096}/,
    name: 'JWT_TOKEN',
  },
]

// Any other long run that reads like a random key: letters of both cases and digits.
const TOKEN = /[A-Za-z0-9_\-+/=]{32,256}/g

function entropy(text: string): number {
  const counts = new Map<string, number>()

  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1)
  let bits = 0

  for (const count of counts.values())
    bits -= (count / text.length) * Math.log2(count / text.length)

  return bits
}

function randomLooking(token: string): boolean {
  if (/^[0-9a-f]+$/i.test(token)) return false
  if (!/[a-z]/.test(token) || !/[A-Z]/.test(token) || !/\d/.test(token)) return false

  return entropy(token) >= 4
}

/** The first thing in `text` that looks like a secret, or null. */
export function detectSecret(text: string): DetectedSecret | null {
  for (const { pattern, name } of KNOWN) {
    const match = pattern.exec(text)

    if (match) return { value: match[0], suggestedName: name }
  }
  for (const match of text.matchAll(TOKEN)) {
    const before = text.slice(Math.max(0, match.index - 8), match.index)

    // A path or an address is not a key.
    if (/(?:\/|:\/\/|\.)$/.test(before) || match[0].includes('/')) continue
    if (randomLooking(match[0])) return { value: match[0], suggestedName: 'API_KEY' }
  }

  return null
}

/**
 * Puts `name` where `value` is in the composer, when one stretch of its text holds it; false
 * when the value is split across the editor's markup, and the draft is left as it was.
 */
export function replaceInEditor(root: Node, value: string, name: string): boolean {
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, 4)

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''

    if (text.includes(value)) {
      node.nodeValue = text.split(value).join(name)

      return true
    }
  }

  return false
}
