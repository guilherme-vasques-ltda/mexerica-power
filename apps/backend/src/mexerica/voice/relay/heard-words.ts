import { voiceNormalize } from './approval-policy'

/** What was heard and what was said, compared word by word: a card's title, and the voice's echo. */

/**
 * Whole words: runs of Latin letters, runs of digits, and every other letter alone, so "card 1",
 * "card-1" and "card1" are the same words, and "card10" or "already" hold no "card 1" or "read".
 */
export const wordsOf = (text: string) =>
  voiceNormalize(text)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .match(/\p{Script=Latin}+|\p{N}+|\p{L}/gu) ?? []

/** How much of the operator's own transcript an echo is looked for in. */
export const SAID_WORDS = 400
/** This many of the operator's words in a row are its voice, not the person's. */
const ECHO_RUN = 4
/** Or this share of the pairs of words. */
const ECHO_SHARE = 0.4

/** Whether these words are what the operator just said, whole or in part. */
export function repeats(words: string[], said: string[]) {
  if (said.length === 0) return true
  const text = ` ${said.join(' ')} `
  const has = (at: number, size: number) =>
    at + size <= words.length && text.includes(` ${words.slice(at, at + size).join(' ')} `)

  if (words.length < 3) return has(0, words.length)
  if (words.some((_, at) => has(at, ECHO_RUN))) return true

  return words.filter((_, at) => has(at, 2)).length / (words.length - 1) >= ECHO_SHARE
}

/** The words a card's title starts with, past what was masked: what the voice has to say of it. */
export const TITLE_WORDS = 8
export const titleStart = (title: string) =>
  title
    .split(/\[[^[\]]*\]/u)
    .map(wordsOf)
    .find((words) => words.length > 0)
    ?.slice(0, TITLE_WORDS) ?? []

/** Whether every word of `name` is said, whole and in order. */
export const named = (words: string[], name: string[]) =>
  name.length > 0 && words.some((_, at) => name.every((word, i) => words[at + i] === word))
