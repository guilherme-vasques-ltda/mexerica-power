import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { createSurfaceWatch } from './surface-watch.ts'

function setup(t: { after: (done: () => void) => void }) {
  let time = 10_000
  let looks = 0
  let found: (surface: string | null) => void = () => {}
  const helpers: (EventEmitter & { stdout: PassThrough; kill: () => boolean; killed: boolean })[] =
    []
  const watch = createSurfaceWatch<string>({
    launch: () => {
      const helper = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        killed: false,
        kill: () => {
          helper.killed = true

          return true
        },
      })

      helpers.push(helper)

      return helper as never
    },
    parse: (value) => (typeof value === 'string' ? value : null),
    look: () => {
      looks++

      return new Promise<string | null>((resolve) => {
        found = resolve
      })
    },
    now: () => time,
  })

  t.after(() => watch.stop())

  return {
    watch,
    helpers,
    looks: () => looks,
    find: async (surface: string | null) => {
      found(surface)
      await new Promise((resolve) => setImmediate(resolve))
    },
    wait: (ms: number) => {
      time += ms
    },
    say: async (line: string) => {
      helpers.at(-1)?.stdout.write(line)
      await new Promise((resolve) => setImmediate(resolve))
    },
    answer: (surface: unknown, at = time) => JSON.stringify({ at, surface }) + '\n',
  }
}

test('a fresh answer is used without looking, and an old one never is', async (t) => {
  const { watch, wait, say, answer, looks } = setup(t)

  await say(answer('editor'))
  assert.equal(watch.read(), null)
  await say(answer('editor'))
  assert.equal(watch.read(), 'editor')
  wait(300)
  assert.equal(watch.read(), 'editor')
  assert.equal(looks(), 1)
  wait(1)
  assert.equal(watch.read(), null)
})

test('without a fresh answer it looks once by itself, and the look ages like any answer', async (t) => {
  const { watch, wait, find, looks } = setup(t)

  assert.equal(watch.read(), null)
  assert.equal(watch.read(), null)
  assert.equal(looks(), 1)
  wait(100)
  await find('editor')
  assert.equal(watch.read(), 'editor')
  wait(201)
  assert.equal(watch.read(), null)
  assert.equal(looks(), 2)
})

test('what the helper says during a look wins over it', async (t) => {
  const { watch, say, answer, find } = setup(t)

  watch.read()
  await say(answer('bank'))
  await find('editor')
  assert.equal(watch.read(), 'bank')
  await say(answer(null, 0))
  watch.read()
  await say(answer(null, 0))
  await find('editor')
  assert.equal(watch.read(), null)
})

test('no window is an answer, and another app in front drops the last one at once', async (t) => {
  const { watch, say, answer, looks } = setup(t)

  watch.read()
  await say(answer(null))
  assert.equal(watch.read(), null)
  assert.equal(looks(), 1)
  await say(answer('editor'))
  assert.equal(watch.read(), 'editor')
  await say(answer(null, 0))
  assert.equal(watch.read(), null)
})

test('a broken line, a time ahead of now and a line with no end allow nothing', async (t) => {
  const { watch, say, answer, helpers } = setup(t)

  watch.read()
  for (const line of ['{broken\n', '{"surface":"editor"}\n', answer('editor', 99_999)]) {
    await say(answer('editor'))
    assert.equal(watch.read(), 'editor')
    await say(line)
    assert.equal(watch.read(), null)
  }
  await say(answer('editor') + 'x'.repeat(70_000))
  assert.equal(helpers[0]?.killed, true)
  assert.equal(watch.read(), null)
})

test('a helper that died gives no answer, and starts again after a second', async (t) => {
  const { watch, wait, say, answer, helpers } = setup(t)

  watch.read()
  await say(answer('editor'))
  helpers[0]?.emit('exit', 1)
  assert.equal(watch.read(), null)
  assert.equal(helpers.length, 1)
  wait(1_000)
  watch.read()
  assert.equal(helpers.length, 2)
  // What the dead one still had to say is not heard.
  helpers[0]?.stdout.write(answer('old'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(watch.read(), null)
})

test('one helper serves many looks', (t) => {
  const { watch, helpers } = setup(t)

  for (let i = 0; i < 50; i++) watch.read()
  assert.equal(helpers.length, 1)
})
