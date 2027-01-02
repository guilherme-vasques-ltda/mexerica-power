import assert from 'node:assert/strict'
import { test } from 'node:test'

import { syncStepAnimations } from './syncStepAnimations.ts'

function setup() {
  const frames: (() => void)[] = []
  const animations = [
    { animationName: 'spin', playState: 'running', startTime: 1234 },
    { animationName: 'codex-shimmer', playState: 'running', startTime: 1234 },
    { animationName: 'pulse', playState: 'running', startTime: 1234 },
    { animationName: 'codex-shimmer', playState: 'paused', startTime: null as number | null },
  ]
  const doc = Object.assign(new EventTarget(), { getAnimations: () => animations })
  const win = new EventTarget()

  Object.assign(globalThis, {
    document: doc,
    window: win,
    requestAnimationFrame: (frame: () => void) => frames.push(frame),
    cancelAnimationFrame: () => {},
  })
  const stop = syncStepAnimations()

  return {
    start: (animationName: string) =>
      doc.dispatchEvent(Object.assign(new Event('animationstart'), { animationName })),
    comeBack: () => win.dispatchEvent(new Event('focus')),
    stop,
    frames,
    animations,
    startTimes: () => animations.map((a) => a.startTime),
  }
}

test('the spinner and the shimmer share one start time, set once per frame', () => {
  const { start, frames, startTimes } = setup()

  start('spin')
  start('spin')
  start('codex-shimmer')
  assert.equal(frames.length, 1)
  frames.shift()?.()
  // A paused one is left alone: a start time would set it running.
  assert.deepEqual(startTimes(), [0, 0, 1234, null])

  start('spin')
  assert.equal(frames.length, 1)
})

test('a shimmer that rested while the window was away is put back in step', () => {
  const { comeBack, frames, animations } = setup()

  Object.assign(animations[3]!, { playState: 'running', startTime: 99 })
  comeBack()
  frames.shift()?.()
  assert.equal(animations[3]!.startTime, 0)
})

test('other animations do not start a pass, and nothing does once stopped', () => {
  const { start, stop, comeBack, frames } = setup()

  start('pulse')
  assert.equal(frames.length, 0)
  stop()
  start('spin')
  comeBack()
  assert.equal(frames.length, 0)
})
