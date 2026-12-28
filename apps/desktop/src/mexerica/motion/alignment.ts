import { direction, wordsOf } from './phrasing.ts'

import type { Shot } from './productionTypes.ts'
import type { SoundCue } from './media/mix.ts'

type Word = { text: string; start: number; end: number }
const key = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

// Accept both the local adapter's tempos-*.json and normalized word lists.
// These files stay local: only the matched onset values enter the project.
function transcript(input: unknown): Word[] {
  if (!input || typeof input !== 'object') throw new Error('Invalid alignment')
  const data = ('alignment' in input ? input.alignment : input) as Record<string, unknown>
  const words = Array.isArray(data) ? data : data.words

  if (Array.isArray(words)) {
    return words.filter((w) => !w.type || w.type === 'word')
  }
  const {
    characters: chars,
    character_start_times_seconds: starts,
    character_end_times_seconds: ends,
  } = data

  if (
    !Array.isArray(chars) ||
    !Array.isArray(starts) ||
    !Array.isArray(ends) ||
    starts.length !== chars.length ||
    ends.length !== chars.length
  )
    throw new Error('Invalid alignment')
  const tokens: Word[] = []
  let word: Word | undefined
  let tag = false

  chars.forEach((ch, i) => {
    if (
      typeof ch !== 'string' ||
      !Number.isFinite(starts[i]) ||
      !Number.isFinite(ends[i]) ||
      starts[i] < 0 ||
      ends[i] < starts[i]
    )
      throw new Error('Invalid timestamp')
    if (ch === '[') tag = true
    if (tag || !ch.trim()) {
      word = undefined
      if (ch === ']') tag = false
    } else if (!word) {
      word = { text: ch, start: starts[i], end: ends[i] }
      tokens.push(word)
    } else {
      word.text += ch
      word.end = ends[i]
    }
  })

  return tokens
}

export function alignVoice(input: unknown, shot: Shot, cue: SoundCue): number[] {
  if (cue.reverso) throw new Error('Reversed voice')
  const tokens = transcript(input)
  const terms = wordsOf(shot.texto).map(key)
  const times: number[] = []
  let prev = -1

  for (const token of tokens) {
    if (
      !Number.isFinite(token.start) ||
      !Number.isFinite(token.end) ||
      token.start < 0 ||
      token.start < prev ||
      token.end < token.start ||
      typeof token.text !== 'string'
    )
      throw new Error('Invalid word')
    prev = token.start
    const local = token.start - cue.corte
    const offset = cue.inicio + local - shot.inicio

    if (local < 0 || local >= cue.duracao || offset < 0 || offset >= shot.fim - shot.inicio)
      continue
    if (terms[times.length] && key(token.text) === terms[times.length])
      times.push(+offset.toFixed(6))
  }
  if (!times.length || times.length !== terms.length) throw new Error('Unmatched voice')
  direction(shot, times, undefined, false)

  return times
}
