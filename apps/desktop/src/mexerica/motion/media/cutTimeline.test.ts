import assert from 'node:assert/strict'
import test from 'node:test'

import { parseProduction } from '../production.ts'

import { drawOverlay } from './cutOverlay.ts'
import { alignClip, clipAt, validateClips } from './cutTimeline.ts'
import { MediaProblem } from './problem.ts'

const plan = parseProduction({
  objetivo: 'Retiming',
  segundos: 2,
  formato: '9:16',
  ativos: [{ id: 'clip', tipo: 'video' }],
  cenas: [
    { id: 'a', objetivo: 'First', inicio: 0, fim: 1, ativos: ['clip'] },
    { id: 'b', objetivo: 'Second', inicio: 1, fim: 2, corte: 2, ativos: ['clip'] },
  ],
})
const moved = structuredClone(plan)

moved.cenas[0].fim = 1.1
moved.cenas[1].inicio = 1.1
moved.cenas[1].corte = 2.1

test('the same output frame can map to different source frames without touching the cut', () => {
  const time = 31 / 30

  assert.equal(clipAt(plan, time)?.offset, 2 + time - 1)
  assert.equal(clipAt(moved, time)?.offset, time)
  assert.equal(clipAt(plan, 1.4)?.offset.toFixed(3), clipAt(moved, 1.4)?.offset.toFixed(3))
  const media = new Map([['clip', { duration: 3 }]])

  validateClips(moved, media)
  const shorter = structuredClone(moved)

  shorter.cenas[1].corte += 0.1
  assert.throws(
    () => validateClips(shorter, media),
    (err: unknown) => err instanceof MediaProblem && err.reason === 'short' && err.asset === 'clip',
  )
})

test('small A/B trims seek despite playback drift tolerance, even after a pending seek', () => {
  const video = { currentTime: 1, duration: 3, playbackRate: 1, seeking: false }
  const origins = new WeakMap<HTMLVideoElement, number>()
  const seek = (offset: number, playing = true) =>
    alignClip(video as HTMLVideoElement, { offset, rate: 1 }, 1, playing, origins)

  seek(1)
  video.currentTime = 1.03
  seek(1)
  assert.equal(video.currentTime, 1.03)
  video.seeking = true
  seek(1 + 1 / 30)
  assert.equal(video.currentTime, 1.03)
  video.seeking = false
  seek(1 + 1 / 30)
  assert.equal(video.currentTime, 1 + 1 / 30)
  video.currentTime += 0.01
  seek(1 + 1 / 30, false)
  assert.equal(video.currentTime, 1 + 1 / 30)
})

test('an overlay waits for both seeks and a cancelled pair never reaches the screen', async () => {
  const events: (number | string)[] = []
  const ctx = {
    globalAlpha: 0,
    resetTransform: () => events.push('reset'),
    save: () => events.push('save'),
    restore: () => events.push('restore'),
    drawImage() {
      events.push(this.globalAlpha)
    },
  }
  const canvas = { cloneNode: () => ({}), getContext: () => ctx } as unknown as HTMLCanvasElement
  const cut = {
    drawFrame(_canvas: HTMLCanvasElement, at: number, edit: typeof plan) {
      assert.equal(at, 1)
      events.push(edit === plan ? 'a' : 'b')

      return Promise.resolve()
    },
  }
  const controller = new AbortController()

  await drawOverlay(cut, canvas, 1, [plan, moved], controller.signal)
  assert.deepEqual(events, ['a', 'b', 'save', 'reset', 1, 0.5, 'restore'])
  const obsolete = drawOverlay(cut, canvas, 1, [plan, moved], controller.signal)

  controller.abort()
  await assert.rejects(obsolete, { name: 'AbortError' })
  assert.deepEqual(events, ['a', 'b', 'save', 'reset', 1, 0.5, 'restore', 'a'])
})
