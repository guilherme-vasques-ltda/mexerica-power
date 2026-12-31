// Which sentences of a post say what the person did not: most of their words, or a number, are in
// nothing the person wrote. Plain word matching, no AI, so it points and the person decides.

/** A sentence goes to the list when at least this share of its words is not in the source. */
export const NEW_WORDS_SHARE = 0.5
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

const sentences = new Intl.Segmenter('pt', { granularity: 'sentence' })
const words = new Intl.Segmenter('pt', { granularity: 'word' })

function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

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

/** A question asks and claims nothing, unless it is words put in someone's mouth. */
const onlyAsks = (sentence: string) =>
  /\?["”'’)\]]*$/u.test(sentence) &&
  // A one-word label ("Segunda: …") names the item, it quotes nobody.
  !/[:"“”«»]/u.test(sentence.replace(/^[\p{L}\p{N}]+:\s/u, ''))

function unsupported(sentence: string, source: Source) {
  if (numbersOf(sentence).some((number) => !source.numbers.has(number))) return true
  if (onlyAsks(sentence)) return false
  const telling = wordsOf(sentence).filter(
    (word) => word.length > IGNORED_LENGTH && !/\d/u.test(word) && !COMMON.has(word),
  )
  const fresh = telling.filter((word) => !known(word, source))

  return telling.length > 0 && fresh.length / telling.length >= NEW_WORDS_SHARE
}

/** The sentences to confirm, exactly as written, each once. */
export function toConfirm(posts: string[], source: Source): string[] {
  const found = posts.flatMap((post) =>
    [
      ...sentences.segment(
        post.replace(THREAD_PLACE, '').replace(/(?<![\p{L}\p{N}])#[\p{L}\p{N}_]+/gu, ''),
      ),
    ]
      .map(({ segment }) => segment.trim())
      .filter((sentence) => sentence && unsupported(sentence, source)),
  )

  return [...new Set(found)]
}
