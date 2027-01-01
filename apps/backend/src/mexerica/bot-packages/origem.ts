// Which sentences of a post say what the person did not: most of their words, or a number, are in
// nothing the person wrote. Plain word matching, no AI, so it points and the person decides.
import { claimsNothing, fold } from './afirma'

/** A sentence goes to the list when at least this share of its words is not in the source. */
export const NEW_WORDS_SHARE = 0.5
/** A sentence that explains or concludes needs less: that is where an explanation of the AI's hides. */
export const EXPLAINING_SHARE = 0.3
const EXPLAINS =
  /\b(?:entao|portanto|porque|pois|por isso|ou seja|quer dizer|significa|(?:nao )?provam?|mostram? que)\b/u

/** Shorter words ("que", "uma", "do") say nothing about where a sentence came from. */
export const IGNORED_LENGTH = 3
/** Words match by their start, so "conserto" meets "consertos" and "consertar". */
const START = 5
const SHORT_START = 4

/** Longer words that carry no fact of their own either. */
const COMMON = new Set(
  (
    'agora ainda antes aquela aquele aqui assim cada como dela dele depois desde dessa desse ' +
    'desta deste entre essa esse esta este estar está estão foram isso isto mais mesma mesmo muita ' +
    'muito nada nessa nesse nesta neste nunca onde para pela pelo porque pode quando quem sempre ' +
    'será seus sobre suas também toda todas todo todos tudo você vocês'
  )
    .split(' ')
    .map((word) => fold(word)),
)

/** A result or a promise: one the person did not give lists its sentence, whatever the rest says. */
const RESULTS =
  /^(?:evita|garant|resolv|econom|poupa|aument|reduz|diminu|melhor|multiplic|recuper|dispens)/u

const sentences = new Intl.Segmenter('pt', { granularity: 'sentence' })
const words = new Intl.Segmenter('pt', { granularity: 'word' })

const wordsOf = (text: string) =>
  [...words.segment(fold(text))].filter((part) => part.isWordLike).map((part) => part.segment)

/** "2.200" and "2200" are the same number. */
const numbersOf = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)*/gu) ?? []).map((number) => number.replace(/\.(?=\d{3}(?!\d))/gu, ''))

/** "2/4" opening a post of a thread is its place in it, not part of what it says. */
const THREAD_PLACE = /^\s*\d{1,2}\/\d{1,2}(?![\d/])[.):]?\s*/u

export type Source = { words: Set<string>; starts: Set<string>; numbers: Set<string> }

export function sourceOf(texts: string[]): Source {
  const all = texts.flatMap((text) => wordsOf(text))

  return {
    words: new Set(all),
    starts: new Set(all.flatMap((word) => [word.slice(0, SHORT_START), word.slice(0, START)])),
    numbers: new Set(texts.flatMap((text) => numbersOf(text))),
  }
}

const known = (word: string, source: Source) =>
  source.words.has(word) ||
  source.starts.has(word.slice(0, START)) ||
  // "novas" from a source that says "nova".
  (word.length <= START + 1 && source.words.has(word.slice(0, SHORT_START)))

function unsupported(sentence: string, source: Source, alone: boolean) {
  if (numbersOf(sentence).some((number) => !source.numbers.has(number))) return true
  if (claimsNothing(sentence, alone)) return false
  const telling = wordsOf(sentence).filter(
    (word) => word.length > IGNORED_LENGTH && !/\d/u.test(word) && !COMMON.has(word),
  )
  const fresh = telling.filter((word) => !known(word, source))

  if (fresh.some((word) => RESULTS.test(word))) return true

  // One new word may be a number written out ("Sete porque…"), so an explanation takes two.
  const share =
    fresh.length > 1 && EXPLAINS.test(fold(sentence)) ? EXPLAINING_SHARE : NEW_WORDS_SHARE

  return telling.length > 0 && fresh.length / telling.length >= share
}

/** The sentences of a post, and whether each has its own line above more text. */
function sentencesOf(post: string) {
  const text = post.replace(THREAD_PLACE, '').replace(/(?<![\p{L}\p{N}])#[\p{L}\p{N}_]+/gu, '')

  return [...sentences.segment(text.trim())].map(({ segment }) => ({
    sentence: segment.trim(),
    alone: segment.slice(segment.trimEnd().length).includes('\n'),
  }))
}

/** The sentences to confirm, exactly as written, each once. */
export function toConfirm(posts: string[], source: Source): string[] {
  const found = posts.flatMap((post) =>
    sentencesOf(post)
      .filter(({ sentence, alone }) => sentence && unsupported(sentence, source, alone))
      .map(({ sentence }) => sentence),
  )

  return [...new Set(found)]
}
