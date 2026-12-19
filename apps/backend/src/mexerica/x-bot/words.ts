// What the bot answers on X. Several wordings, because X refuses a text the account already posted.
export type AckLanguage = 'pt' | 'en'

const ANSWERS: Record<AckLanguage, readonly string[]> = {
  pt: [
    'Salvo no Mexerica ✅',
    'Prontinho, salvo no Mexerica ✅',
    'Guardado no Mexerica ✅',
    'Feito! Salvo no Mexerica ✅',
    'Anotado e salvo no Mexerica ✅',
  ],
  en: [
    'Saved to Mexerica ✅',
    'Done, saved to Mexerica ✅',
    'Got it, saved to Mexerica ✅',
    'All set, saved to Mexerica ✅',
    'Noted and saved to Mexerica ✅',
  ],
}

/** The person's language: what X detected in their post, else the language of their app. */
export function ackLanguage(
  postLang: string | undefined,
  appLocale: string | undefined,
): AckLanguage {
  const pick = (value: string | undefined) =>
    value?.toLowerCase().startsWith('pt')
      ? 'pt'
      : value?.toLowerCase().startsWith('en')
        ? 'en'
        : null

  return pick(postLang) ?? pick(appLocale) ?? 'en'
}

/** The wordings to try, starting at one chosen by the post id so answers vary. */
export function ackTexts(language: AckLanguage, seed: string): string[] {
  const list = ANSWERS[language]
  let hash = 0

  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const start = hash % list.length

  return [...list.slice(start), ...list.slice(0, start)]
}
