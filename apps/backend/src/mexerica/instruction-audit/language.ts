import { words } from './lexicon'
import { english } from './lexicon-en'
import { spanish } from './lexicon-es'
import { portuguese } from './lexicon-pt'
import { fold } from './sentences'

import type { Lexicon } from './lexicon'

export const LEXICONS: readonly Lexicon[] = [portuguese, english, spanish]

// Common words of the app's other languages in Latin letters, only to tell them apart.
const OTHERS = [
  // French
  'le la les un une des du de et ou mais est sont vous nous il elle ils je tu ne pas que qui dans pour par sur avec sans ce cette ces votre notre toujours jamais tout tous soyez sois repondez reponds aux au en se plus',
  // Italian
  'il lo la gli le un uno una di del della dei delle e o ma che non per con da in nel nella sono sei essere sii questo questa sempre mai tutto tutti rispondi quando come piu tuo tua io si al alla',
  // German
  'der die das den dem ein eine einen und oder aber ist sind du sie ich wir nicht kein immer nie mit von zu fur auf im in bei wenn als wie dein deine sei antworte alle nur auch',
  // Indonesian
  'yang dan atau di ke dari untuk dengan ini itu tidak jangan selalu adalah kamu anda saya kami semua jika bila pada akan harus jawab balas setiap dalam bantu',
  // Polish
  'i w z na do nie jest sa sie ze to jak ale lub oraz dla od po przy zawsze nigdy ty twoj badz odpowiadaj wszystkie kazdy jesli gdy tylko przez',
  // Guarani
  'ha pe gui upe hagua ndaha nde che ko petei rehe ndive avei tembiapo mba e mbae ani opa',
].map(words)

const LETTER = /\p{L}/gu
const LATIN = /\p{Script=Latin}/gu
const OTHER_SCRIPT_SHARE = 0.2
const SHORT_TEXT_WORDS = 8
const KNOWN_WORDS_SHARE = 0.15

const count = (tokens: string[], known: ReadonlySet<string>) =>
  tokens.filter((token) => known.has(token)).length

/** Whether the text is, with reasonable certainty, in a language the protection rules cover. */
export function coversLanguage(text: string): boolean {
  const letters = text.match(LETTER)?.length ?? 0
  const latin = text.match(LATIN)?.length ?? 0

  if (!letters || letters - latin > letters * OTHER_SCRIPT_SHARE) return false
  const tokens = fold(text).match(/[a-z]+/gu) ?? []
  const covered = Math.max(...LEXICONS.map(({ common }) => count(tokens, common)))
  const other = Math.max(...OTHERS.map((common) => count(tokens, common)))

  return (
    covered > other &&
    (tokens.length < SHORT_TEXT_WORDS || covered >= tokens.length * KNOWN_WORDS_SHARE)
  )
}
