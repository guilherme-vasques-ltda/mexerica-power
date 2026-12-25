// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const SKILLS_TOKEN = /nuphos-runtime-skills-v1\.[^\s"'\\]+/gu

// Far longer than any token, so a run that never ends is not held forever.
const MAX_HELD = 4_096

/**
 * Replaces every runtime skills token in `text`. While the text is still `growing`, a token that
 * reaches its end stays: masking the part that arrived would let the rest through as plain text.
 */
export function redactSkillsTokens(text: string, growing = false): string {
  return text.replace(SKILLS_TOKEN, (token, at: number) =>
    growing && at + token.length === text.length && token.length < MAX_HELD ? token : '[redacted]',
  )
}
