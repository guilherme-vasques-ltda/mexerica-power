import type { Production, Shot } from './productionTypes.ts'

function sameSource(a: Shot, b: Shot) {
  return (
    a.id === b.id &&
    a.inicio === b.inicio &&
    a.fim === b.fim &&
    a.midia === b.midia &&
    a.corte === b.corte
  )
}

// Both takes play the current local mix. A visual comparison must be able to
// draw the same source frame with either set of titles and motion instructions.
export function comparisonScenes(before: Production, after: Production) {
  if (
    before.estilo !== after.estilo ||
    before.segundos !== after.segundos ||
    before.cenas.length !== after.cenas.length
  )
    return []

  const global =
    before.formato !== after.formato ||
    JSON.stringify(before.evento) !== JSON.stringify(after.evento) ||
    JSON.stringify(before.marca) !== JSON.stringify(after.marca)
  const scenes: number[] = []

  for (const [i, a] of before.cenas.entries()) {
    const b = after.cenas[i]

    if (!sameSource(a, b)) return []
    if (
      global ||
      a.texto !== b.texto ||
      a.valor !== b.valor ||
      a.ponte !== b.ponte ||
      JSON.stringify(a.ritmo) !== JSON.stringify(b.ritmo)
    )
      scenes.push(i)
  }

  return scenes
}

// Include both shoulders of the cut. Start paused inside the shot, so a
// person can toggle A/B immediately. Play always starts at the lead-in.
export function compareRange(shot: Shot, seconds: number) {
  return {
    start: Math.max(0, shot.inicio - 0.4),
    end: Math.min(seconds, shot.fim + 0.4),
    at: shot.inicio + (shot.fim - shot.inicio) * 0.8,
  }
}
