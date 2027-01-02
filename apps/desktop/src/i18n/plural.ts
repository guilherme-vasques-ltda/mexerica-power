// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale } from './index.ts'

/** The plural form of the language: languages with more than two need their own "few". */
export function plural(count: number, one: () => string, few: () => string, many: () => string) {
  // English stands in where Intl lacks the language (Guarani), not the computer's own.
  const form = new Intl.PluralRules([locale, 'en']).select(count)

  if (form === 'one') return one()

  return form === 'few' ? few() : many()
}
