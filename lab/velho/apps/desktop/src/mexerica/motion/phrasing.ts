import type { Shot } from './productionTypes.ts'

// Work on the same frame grid as the desktop player and encoder. Shot times can
// also come from a 24 fps cut, so prefer the first frame inside each interval.
export const frameAt = (time: number) => Math.ceil(time * 30 - 1e-7)
export const wordsOf = (text: string) => text.split(/[\s|]+/u).filter(Boolean)
export type Direction = Pick<Shot, 'ritmo' | 'ponte'>

export function direction(
  s: Pick<Shot, 'texto' | 'inicio' | 'fim'>,
  ritmo: unknown,
  ponte: unknown,
  last: boolean,
): Direction {
  const out: Direction = {}

  if (ritmo !== undefined) {
    if (
      !Array.isArray(ritmo) ||
      !ritmo.length ||
      ritmo.length !== wordsOf(s.texto).length ||
      !ritmo.every(
        (n, i) =>
          typeof n === 'number' &&
          Number.isFinite(n) &&
          n >= 0 &&
          (!i || n >= ritmo[i - 1]) &&
          frameAt(s.inicio + n) < frameAt(s.fim),
      )
    )
      throw new Error('Invalid word times')
    out.ritmo = [...ritmo]
  }
  if (ponte !== undefined) {
    if (last || (ponte !== 'palavra' && ponte !== 'forma')) throw new Error('Invalid transition')
    out.ponte = ponte
  }

  return out
}

// First readable instants of the original animations, in seconds relative to
// each shot. Custom cues have an exact onset and no invisible lead-in.
const original: Record<string, number[]> = {
  plano01: [0.32],
  plano02: [0, 0.6, 1.25],
  plano04: [0.03],
  plano05: [0.02],
  plano07: [0.02, 2.14, 2.58],
  plano09: [0, 0.33],
  plano13: [0, 0.525, 1.075],
  plano14: [0, 0.14],
  plano15: [0.03],
  plano17: [0.1],
  plano18: [0.17],
  plano20: [0.04, 0.35],
  plano21: [0.16, 0.82, 1.75],
}

export function phrases(shot: Shot, samba: boolean) {
  const parts = samba ? shot.texto.split('|') : [shot.texto]
  const starts = samba
    ? shot.id === 'plano21' && parts.length < 3
      ? [0.17, 0.47]
      : original[shot.id]
    : [(shot.fim - shot.inicio) / 12]
  let n = 0
  const groups = parts.map((part, i) => {
    const words = wordsOf(part)
    const index = n

    n += words.length
    const times = words.map((_, j) => shot.ritmo?.[index + j] ?? starts?.[i] ?? 0.06)

    return {
      text: part.trim(),
      words,
      index,
      times,
      at: times[0] ?? starts?.[i] ?? 0,
      end: shot.fim - shot.inicio,
    }
  })

  if (samba) {
    if (shot.id === 'plano13')
      for (let i = 1; i < groups.length; i++) groups[i - 1].end = groups[i].at
    if (shot.id === 'plano21' && groups.length === 3) groups[0].end = groups[1].at
    if (shot.id === 'plano07' && groups.length > 1) groups[0].end = shot.ritmo ? groups[1].at : 0.8
    if (!shot.ritmo && shot.id === 'plano18') groups[0].end = 1.25
    if (!shot.ritmo && shot.id === 'plano19') groups[0].end = 1.1
  }

  return groups
}

export type Phrase = ReturnType<typeof phrases>[number]

const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Check the visible suffix too. A late final phrase can be unreadable even if
// the entire title divided by the scene duration looks comfortably short.
export function reading(shot: Shot, samba: boolean) {
  return phrases(shot, samba)
    .filter((g) => g.words.length)
    .map((g) => {
      const stop = frameAt(shot.inicio + g.end)
      const start = frameAt(shot.inicio)
      const maskEnd = start + (shot.ficha?.mascara?.fim ?? 0)
      const remaining = (i: number) =>
        Math.max(0, stop - Math.max(maskEnd, frameAt(shot.inicio + g.times[i])))
      const late = g.words.findIndex((_, i) => {
        if (i && g.times[i] === g.times[i - 1]) return false
        const text = g.words.slice(i)
        const seconds = remaining(i) / 30

        return (
          Array.from(glyphs.segment(text.join(' '))).length > seconds * 18 ||
          (text.length > 1 && text.length > seconds * 4.5)
        )
      })
      const warning =
        late < 0 ? undefined : { text: g.words.slice(late).join(' '), frames: remaining(late) }

      const fullFrames = remaining(g.words.length - 1)

      return {
        ...g,
        frames: Math.max(0, stop - frameAt(shot.inicio + g.times[0])),
        fullFrames,
        warning,
      }
    })
}

// Keep the offsets between words when moving an aligned phrase. Restrict
// both ends to adjacent cues and to the last frame of the scene.
export function timingRange(shot: Shot, times: number[], index: number, count: number) {
  const frame = (i: number) => frameAt(shot.inicio + times[i])
  const value = frame(index)
  const min = index ? frame(index - 1) : frameAt(shot.inicio)
  const limit = times[index + count] ?? (frameAt(shot.fim) - 1) / 30 - shot.inicio
  const max = frameAt(shot.inicio + limit) - (frame(index + count - 1) - value)

  function shift(target: number) {
    const delta = Math.min(max, Math.max(min, target)) - value

    return times.map((time, i) => {
      if (i < index || i >= index + count || !delta) return time
      const onset = +((frame(i) + delta) / 30 - shot.inicio).toFixed(10)

      return Math.max(times[index - 1] ?? 0, Math.min(limit, onset))
    })
  }

  return { frame, value, min, max, shift }
}

export function reveal(group: Phrase, elapsed: number) {
  const until = group.times.findIndex((start) => start > elapsed + 1e-7)

  return until < 0 ? group.text : group.words.slice(0, until).join(' ')
}
