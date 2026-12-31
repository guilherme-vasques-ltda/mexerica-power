import assert from 'node:assert/strict'
import { test } from 'node:test'

import { previewWatch } from './watch.ts'

import type { Frame, Page } from './watch.ts'

const timing = { every: 5, answer: 20, grace: 5, draw: 0, restart: 1 }
const never = () => new Promise<never>(() => {})
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function setUp({ canClose = true } = {}) {
  const frames: Frame[] = []
  const closed: number[] = []
  let restarts = 0
  let held = false
  const page: Page = {
    frames: () => frames,
    restarted: () => {
      restarts += 1
    },
  }
  const watch = previewWatch(
    {
      closeProcess: (pid) => {
        closed.push(pid)
        if (canClose) frames.length = 0

        return canClose
      },
      pages: () => [page],
    },
    timing,
  )

  return {
    add: (name: string) =>
      frames.push({
        name,
        osProcessId: 7,
        // A frame that runs no script refuses, and that is an answer.
        executeJavaScript: () => (held ? never() : Promise.reject(new Error('Script not run'))),
      }),
    hold: () => {
      held = true
    },
    remove: () => {
      frames.length = 0
    },
    watch: (name: string) => watch(page, name),
    closed,
    restarts: () => restarts,
  }
}

test('only the preview that stopped the process is closed, and the others are drawn again', async () => {
  const { add, hold, watch, closed, restarts } = setUp()

  add('first')
  const first = watch('first')

  await wait(40)
  hold()
  add('second')
  assert.equal(await watch('second'), true)
  assert.equal(await first, false)
  assert.deepEqual(closed, [7])
  assert.equal(restarts(), 1)
})

test('a preview that answers stays, and leaving the page ends its watch', async () => {
  const { add, remove, watch, closed } = setUp()

  add('one')
  const one = watch('one')

  await wait(60)
  remove()
  assert.equal(await one, false)
  assert.deepEqual(closed, [])
})

test('a process that cannot be closed leaves the preview as it is', async () => {
  const { add, hold, remove, watch, restarts } = setUp({ canClose: false })

  add('one')
  hold()
  const one = watch('one')

  await wait(80)
  assert.equal(restarts(), 0)
  remove()
  assert.equal(await one, false)
})

/** Frames stay listed for a moment after their process is closed, as in the app. */
function lingering(extra: Frame[] = []) {
  const closed: number[] = []
  let held = false
  const names = ['one', 'two', 'three']
  const frame = (name: string): Frame => ({
    name,
    osProcessId: 7,
    executeJavaScript: () => (held ? never() : Promise.resolve(0)),
  })
  let frames = [...names.map(frame), ...extra]
  const page: Page = { frames: () => frames, restarted: () => {} }
  const watch = previewWatch(
    {
      closeProcess: (pid) => {
        closed.push(pid)
        setTimeout(() => {
          frames = []
        }, 1)

        return true
      },
      pages: () => [page],
    },
    timing,
  )

  return {
    closed,
    hold: () => {
      held = true
    },
    add: (name: string) => {
      frames = [...frames, frame(name)]

      return watch(page, name)
    },
    drawn: names.map((name) => watch(page, name)),
    leave: () => {
      frames = []
    },
  }
}

test('previews that notice the same freeze together close the process once', async () => {
  const { add, closed, drawn, hold } = lingering()

  await wait(40)
  hold()
  assert.equal(await add('culprit'), true)
  assert.deepEqual(await Promise.all(drawn), [false, false, false])
  assert.deepEqual(closed, [7])
})

test('a game that holds the process beside previews already drawn is left to finish', async () => {
  const game: Frame = { name: 'nuphos-artifact', osProcessId: 7, executeJavaScript: never }
  const { closed, drawn, hold, leave } = lingering([game])

  await wait(40)
  hold()
  await wait(120)
  assert.deepEqual(closed, [])
  leave()
  assert.deepEqual(await Promise.all(drawn), [false, false, false])
})
