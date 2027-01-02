// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The words that end a talk with Skyberga, over its voice or right after an answer.
const HUSH = new Set([
  'para',
  'parar',
  'pare',
  'chega',
  'obrigado',
  'obrigada',
  'silencio',
  'stop',
  'enough',
  'thanks',
])

export const voiceWords = (text: string): string[] =>
  text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

export const hushes = (word: string | undefined) => word !== undefined && HUSH.has(word)

/** One or two of these words and nothing else, such as "pare, obrigado". */
export function isHush(text: string) {
  const words = voiceWords(text)

  return words.length > 0 && words.length <= 2 && words.every(hushes)
}
