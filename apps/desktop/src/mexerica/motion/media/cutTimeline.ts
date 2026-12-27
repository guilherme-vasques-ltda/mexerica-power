import { MediaProblem } from './problem.ts'

import type { Production } from '../productionTypes.ts'

export function sceneAt(p: Production, t: number) {
  const at = p.cenas.findIndex((s) => s.fim > t)

  return at < 0 ? p.cenas.length - 1 : at
}
export function clipAt(p: Production, t: number) {
  if (p.estilo === 'pulso') {
    if (t < 1.8) return { key: 'mesa', offset: 1.34 + t * 0.52, rate: 0.52 }
    if (t >= 6.48 && t < 7) return { key: 'mesa', offset: 89 / 30 + (t - 6.48) * 1.4, rate: 1.4 }
    if (t >= 14.2 && t < 18.5) return { key: 'show', offset: 0.48 + (t - 14.2), rate: 1 }

    return
  }
  const scene = p.cenas[sceneAt(p, t)]

  if (scene.midia) return { key: scene.midia, offset: scene.corte + t - scene.inicio, rate: 1 }
}

export function validateClips(plan: Production, videos: ReadonlyMap<string, { duration: number }>) {
  for (const s of plan.cenas) {
    const point = clipAt(plan, s.fim - 0.001)
    const el = point && videos.get(point.key)

    if (el && point.offset > el.duration + 0.05) throw new MediaProblem(point.key, 'short')
  }
}

// Ordinary playback can absorb small amounts of clock drift. A cut to
// another part of the same clip must instead honor even a one-frame trim.
export function alignClip(
  el: HTMLVideoElement,
  point: { offset: number; rate: number },
  time: number,
  playing: boolean,
  origins: WeakMap<HTMLVideoElement, number>,
) {
  if (el.seeking) return
  const origin = point.offset - time * point.rate
  const previous = origins.get(el)
  const continuous = previous !== undefined && Math.abs(origin - previous) < 1e-7
  const desired = Math.min(Math.max(0, el.duration - 0.01), point.offset)

  if (el.playbackRate !== point.rate) el.playbackRate = point.rate
  if (Math.abs(el.currentTime - desired) > (playing && continuous ? 0.105 : 0.0005))
    el.currentTime = desired
  origins.set(el, origin)
}
