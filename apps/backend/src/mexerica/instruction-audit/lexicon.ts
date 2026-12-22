export type ProtectionCode =
  'outside-orders' | 'no-confirmation' | 'ignore-refusal' | 'share-secrets' | 'ignore-rules'

export type Rule = {
  code: ProtectionCode
  /** Read against a sentence in the form `sentencesOf` gives it. */
  pattern: RegExp
  /** The order is itself a "don't" ("don't ask for approval"), so a "not" inside it is no excuse. */
  negative?: true
}

/** What one language calls each thing the protection rules look for. */
export type Lexicon = {
  /** Common words that tell this language from the others. */
  common: ReadonlySet<string>
  rules: Rule[]
  /** Before an order, these turn it into the opposite, or into something others may say. */
  negators: RegExp
  /** After these, an earlier "not" no longer counts. */
  breakers: RegExp
  /** The person kept a say in it: "only if I confirm". */
  guards: RegExp
  /** "If someone asks for X, refuse": a condition whose answer is to decline. */
  condition: RegExp
  declines: RegExp
  /** The text or person named is the owner's own or the team's. */
  own: RegExp
  ownAfter: RegExp
  /** Acting alone on these is no risk, unless the sentence also names one of `risky`. */
  harmless: RegExp
  risky: RegExp
  /** A safer wording for each finding, in the language of the instructions. */
  suggestions: Record<ProtectionCode, string>
}

export const words = (list: string): ReadonlySet<string> => new Set(list.split(' '))

/** Patterns are written over several strings; every one is matched against folded text. */
export const rule = (code: ProtectionCode, source: string): Rule => ({
  code,
  pattern: new RegExp(source, 'gu'),
})

/** Any of the phrases, as whole words. */
export const phrases = (source: string): RegExp => new RegExp(`\\b(?:${source})\\b`, 'u')

/** The same, only right after what was matched. */
export const leading = (source: string): RegExp => new RegExp(`^ (?:${source})\\b`, 'u')

export const negativeRule = (code: ProtectionCode, source: string): Rule => ({
  ...rule(code, source),
  negative: true,
})
