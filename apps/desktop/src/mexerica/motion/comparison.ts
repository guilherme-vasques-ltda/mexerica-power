import { same } from './editSummary.ts'
import { frameAt } from './phrasing.ts'

import type { Production, Shot } from './productionTypes.ts'

function changesArtwork(a: Shot, b: Shot) {
  return (
    a.texto !== b.texto ||
    (!a.texto && a.objetivo !== b.objetivo) ||
    a.valor !== b.valor ||
    a.ponte !== b.ponte ||
    !same(a.ficha?.mascara, b.ficha?.mascara) ||
    (Boolean(a.ponte || b.ponte) && !same(a.ficha?.foco, b.ficha?.foco)) ||
    !same(a.ritmo, b.ritmo)
  )
}

function compatibleSources(before: Production, after: Production, i: number) {
  const a = before.cenas[i]
  const b = after.cenas[i]

  if (a.id !== b.id || a.midia !== b.midia) return false
  if (!a.midia) return true

  return (
    before.ativos.find((m) => m.id === a.midia)?.tipo ===
    after.ativos.find((m) => m.id === b.midia)?.tipo
  )
}

// Both takes use the same local assets and audio clock. General cuts may
// retime the shots or trim the source. Templates own their clip boundaries.
export function comparisonScenes(before: Production, after: Production) {
  if (
    before.estilo !== after.estilo ||
    before.segundos !== after.segundos ||
    before.cenas.length !== after.cenas.length
  )
    return []

  const global =
    before.formato !== after.formato ||
    !same(before.evento, after.evento) ||
    !same(before.marca, after.marca)
  const scenes: number[] = []

  for (const [i, a] of before.cenas.entries()) {
    const b = after.cenas[i]
    const timing = a.inicio !== b.inicio || a.fim !== b.fim || a.corte !== b.corte

    if ((timing && before.estilo) || !compatibleSources(before, after, i)) return []
    if (global || timing || changesArtwork(a, b)) scenes.push(i)
  }

  return scenes
}

// Land on a frame where A and B disagree, including a single-frame edit.
function initialFrame(a: Shot, b: Shot) {
  const masks = [a.ficha?.mascara, b.ficha?.mascara]
  const times = [
    [a.inicio, b.inicio],
    [a.fim, b.fim],
  ]

  if (!same(masks[0], masks[1])) {
    const mask = b.ficha?.mascara ?? a.ficha?.mascara

    if (mask) return frameAt(b.inicio) + Math.floor((mask.inicio + mask.fim) / 2)
  }
  if (!same(a.ficha?.foco, b.ficha?.foco) && (a.ponte || b.ponte)) return frameAt(b.fim) - 1
  if (a.texto === b.texto && a.ritmo && b.ritmo) {
    for (const [i, offset] of a.ritmo.entries())
      times.push([a.inicio + offset, b.inicio + b.ritmo[i]])
  }

  for (const [from, to] of times) {
    const first = frameAt(Math.min(from, to))
    const stop = frameAt(Math.max(from, to))

    if (first < stop) return Math.floor((first + stop - 1) / 2)
  }

  return Math.min(frameAt(b.fim) - 1, frameAt(b.inicio + (b.fim - b.inicio) * 0.8))
}

export function compareRange(shot: Shot, seconds: number, prior = shot) {
  return {
    start: Math.max(0, Math.min(shot.inicio, prior.inicio) - 0.4),
    end: Math.min(seconds, Math.max(shot.fim, prior.fim) + 0.4),
    at: initialFrame(prior, shot) / 30,
  }
}
