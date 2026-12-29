import { locale } from '../../i18n/index.ts'

const sentences = new Intl.Segmenter(locale, { granularity: 'sentence' })

/** What a card has room for: the first sentence of a description its page shows whole. */
export function firstSentence(text: string): string {
  const [first] = sentences.segment(text)

  return first ? first.segment.trim() : text
}
