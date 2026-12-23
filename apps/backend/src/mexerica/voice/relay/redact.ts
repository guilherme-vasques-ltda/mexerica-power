import { redactSecrets } from '@/lib/secrets/scan'
import { shannonEntropy } from '@/lib/secrets/nuphos-rule'

/**
 * The one way text reaches a voice provider or the router: secrets redacted, long codes hidden,
 * then cut to size, in that order so no secret is left half cut. Only `Redacted` text can be sent,
 * so a string that skipped this does not compile.
 */

declare const redacted: unique symbol
export type Redacted = string & { readonly [redacted]: true }

/** How long each kind of text may be once redacted; an update fits one GPT-Live append. */
export const REDACTED_MAX = { update: 1_800, message: 1_500, card: 600, request: 4_000 } as const
export type RedactedKind = keyof typeof REDACTED_MAX

export const MORE = ' (the rest is in the chat)'
const LONG_CODE = /[A-Za-z0-9_+/=-]{24,}/gu

/** Where a secret was taken out of a text. */
const SECRET_MASK = /\[REDACTED:[a-z\d-]+\]/u

export const masksSecret = (text: string) => SECRET_MASK.test(text)

/** In a card, words joined by marks are a name to be read, unless they are an id. */
const CARD_CODE = /[a-z\d+=]{24,}|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/giu

/** What a card's title is read after. */
export const CARD_INTRO = 'the Bot wants to: '
export const LONG_CODE_TEXT = '[long code]'

/** A long run of letters and digits that looks random: a hash, a key, an id nobody should hear. */
const looksLikeCode = (run: string) =>
  /\d/u.test(run) && /[A-Za-z]/u.test(run) && shannonEntropy(run) >= 3

/** The server's own fixed sentences, which carry nobody's words. */
export const fixedText = (text: string) => text as Redacted

/**
 * A card's text whole, for the voice to read in parts (reading.ts): secrets redacted as anywhere,
 * and a random code told by its length, never dropped. A path is no code, however long.
 */
export async function forCard(text: string): Promise<string> {
  const { redacted: clean } = await redactSecrets(text)

  return clean.replace(CARD_CODE, (run) =>
    looksLikeCode(run) ? `[code of ${run.length} characters]` : run,
  )
}

export async function forProvider(text: string, kind: RedactedKind): Promise<Redacted> {
  const { redacted: clean } = await redactSecrets(text)
  const hidden = clean.replace(LONG_CODE, (run) => (looksLikeCode(run) ? LONG_CODE_TEXT : run))
  const max = REDACTED_MAX[kind]

  if (hidden.length <= max) return hidden as Redacted

  return `${hidden.slice(0, max - MORE.length).trimEnd()}${MORE}` as Redacted
}
