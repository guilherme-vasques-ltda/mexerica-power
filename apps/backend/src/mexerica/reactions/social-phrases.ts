// Which notes are only social words, and the reaction each gets: rules, no model.

const MAX_NOTE = 40
const MAX_PHRASES = 2

type Kind = 'congrats' | 'thanks' | 'ok' | 'greeting'

const PHRASES: Record<Kind, Record<string, string>> = {
  congrats: Object.fromEntries(
    ['parabens', 'congrats', 'congratulations', 'felicidades', 'felicitaciones', '🎉'].map((p) => [
      p,
      '🎉',
    ]),
  ),
  thanks: Object.fromEntries(
    [
      'valeu',
      'vlw',
      'valeu mesmo',
      'obrigado',
      'obrigada',
      'muito obrigado',
      'muito obrigada',
      'obg',
      'brigado',
      'brigada',
      'thanks',
      'thank you',
      'thanks a lot',
      'thx',
      'ty',
      'gracias',
      'muchas gracias',
      '🙏',
    ].map((p) => [p, '🙏']),
  ),
  ok: Object.fromEntries(
    [
      'ok',
      'okay',
      'beleza',
      'blz',
      'perfeito',
      'top',
      'certo',
      'combinado',
      'fechou',
      'fechado',
      'entendi',
      'ta bom',
      'great',
      'cool',
      'nice',
      'perfect',
      'got it',
      'sounds good',
      'de acuerdo',
      'perfecto',
      '👍',
      '👌',
    ].map((p) => [p, '👍']),
  ),
  greeting: {
    oi: '👋',
    ola: '👋',
    opa: '👋',
    hi: '👋',
    hello: '👋',
    hey: '👋',
    hola: '👋',
    'boa tarde': '👋',
    'good afternoon': '👋',
    'buenas tardes': '👋',
    'bom dia': '☀️',
    'good morning': '☀️',
    'buenos dias': '☀️',
    'buen dia': '☀️',
    'boa noite': '🌙',
    'good night': '🌙',
    'buenas noches': '🌙',
  },
}

const ORDER: Kind[] = ['congrats', 'thanks', 'ok', 'greeting']

export const GREETING_EMOJI = [...new Set(Object.values(PHRASES.greeting))]

export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[!.,;:~]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()

function phraseAt(
  words: string[],
  at: number,
): { kind: Kind; emoji: string; length: number } | null {
  for (const length of [3, 2, 1]) {
    const phrase = words.slice(at, at + length).join(' ')

    if (at + length > words.length) continue
    for (const kind of ORDER) {
      const emoji = PHRASES[kind][phrase]

      if (emoji) return { kind, emoji, length }
    }
  }

  return null
}

/** The reaction a note gets when it is only social words, or null when it says anything else. */
export function socialReaction(text: string): { kind: Kind; emoji: string } | null {
  if (text.length > MAX_NOTE || text.includes('?')) return null
  const words = normalize(text).split(' ').filter(Boolean)
  const found: { kind: Kind; emoji: string }[] = []

  for (let at = 0; at < words.length;) {
    const phrase = phraseAt(words, at)

    if (!phrase || found.length === MAX_PHRASES) return null
    found.push(phrase)
    at += phrase.length
  }

  return ORDER.flatMap((kind) => found.filter((phrase) => phrase.kind === kind))[0] ?? null
}
