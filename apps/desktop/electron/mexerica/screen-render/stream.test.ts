import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ScreenRenderStream, withScreenRender } from './stream.ts'

import type { Draw } from './stream.ts'

const png = Buffer.from('png')
const preview = Buffer.from('jpeg')
const request = { t: 'render', html: '<p>oi</p>', width: 1080, height: 1350 }

function ask(draw: Draw, message: unknown = request) {
  const stream = new ScreenRenderStream(draw)

  return new Promise<Record<string, unknown>>((resolve) => {
    stream.addEventListener('message', ({ data }) => resolve(JSON.parse(String(data))))
    stream.addEventListener('open', () => stream.send(JSON.stringify(message)))
  })
}

const drawn: Draw = () => Promise.resolve({ png, preview, warnings: [] })

test('one screen in, its PNG and warnings out', async () => {
  assert.deepEqual(await ask(drawn), {
    t: 'result',
    png: png.toString('base64'),
    preview: preview.toString('base64'),
    warnings: [],
  })
})

test('only the offered sizes are drawn', async () => {
  const never: Draw = () => Promise.reject(new Error('drawn'))

  assert.equal((await ask(never, { ...request, width: 800 })).error, 'invalid')
  assert.equal((await ask(never, { ...request, t: 'other' })).error, 'invalid')
})

test('a PNG past the frame, a timeout and a crash are told apart', async () => {
  const big: Draw = () =>
    Promise.resolve({ png: Buffer.alloc(6 * 1024 * 1024), preview, warnings: [] })

  assert.equal((await ask(big)).error, 'too_large')
  assert.equal((await ask(() => Promise.reject(new Error('timeout')))).error, 'timeout')
  assert.equal((await ask(() => Promise.reject(new Error('boom')))).error, 'failed')
})

test('a third screen at once is refused', async () => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const slow: Draw = async () => {
    await held

    return { png, preview, warnings: [] }
  }
  const first = ask(slow)
  const second = ask(slow)

  assert.equal((await ask(slow)).error, 'busy')
  release()
  await Promise.all([first, second])
})

test('the computer announces that it draws', () => {
  assert.equal(withScreenRender(() => ({ agents: {} }))().screenRender, true)
})
