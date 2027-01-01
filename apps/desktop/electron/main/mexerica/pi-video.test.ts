import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { createPiVideo } from './pi-video.ts'

import type { OpenabProcessOptions, RuntimeProcess } from '../local-runtime/controller-types.ts'

function agent() {
  const started: OpenabProcessOptions[] = []
  const exits: ((code: number | null) => void)[] = []
  const process = {
    start: async (options: OpenabProcessOptions) => {
      started.push(options)

      return {} as never
    },
    stop: async () => {},
    onExit: (listener: (code: number | null) => void) => {
      exits.push(listener)

      return () => {}
    },
  } satisfies RuntimeProcess

  return { process, started, exit: () => exits.forEach((listener) => listener(0)) }
}

const options = (provider: string) =>
  ({ provider, secretEnv: { KEEP: '1' } }) as unknown as OpenabProcessOptions

test('only a running Pi can have this app read a video, and only a video', async (t) => {
  const seen: unknown[] = []
  const video = createPiVideo(async ({ mime, bytes }, mode) => {
    seen.push([mime, bytes.toString(), mode])
    if (bytes.toString() === 'long') throw Object.assign(new Error('limit'), { code: 'limit' })
    if (bytes.toString() === 'bad') throw new Error('private detail')

    return { durationMs: 900, frames: mode === 'frames' ? [{ atMs: 450, bytes }] : [] }
  })

  t.after(video.close)
  const pi = agent()
  const other = agent()

  await video.wrap(other.process).start(options('opencode'))
  assert.deepEqual(other.started[0]?.secretEnv, { KEEP: '1' })
  const wrapped = video.wrap(pi.process)

  await wrapped.start(options('pi'))
  const env = pi.started[0]?.secretEnv as Record<string, string>

  assert.equal(env.KEEP, '1')
  const ask = async (
    path: string,
    body: string,
    { key = env.MEXERICA_VIDEO_DECODER_KEY, type = 'video/mp4' } = {},
  ) => {
    const response = await fetch(`${env.MEXERICA_VIDEO_DECODER}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': type },
      body,
    })

    return [response.status, await response.json()]
  }

  assert.deepEqual(await ask('/native', 'clip'), [200, { durationMs: 900, frames: [] }])
  assert.deepEqual(await ask('/frames', 'clip'), [
    200,
    { durationMs: 900, frames: [{ atMs: 450, data: Buffer.from('clip').toString('base64') }] },
  ])
  assert.deepEqual(await ask('/frames', 'long'), [422, { code: 'limit' }])
  assert.deepEqual(await ask('/frames', 'bad'), [422, { code: 'format' }])
  const before = seen.length

  assert.equal((await ask('/frames', 'clip', { key: 'guess' }))[0], 401)
  assert.equal((await ask('/frames', 'clip', { type: 'text/html' }))[0], 400)
  assert.equal((await ask('/other', 'clip'))[0], 400)
  pi.exit()
  assert.equal((await ask('/frames', 'clip'))[0], 401)
  await wrapped.start(options('pi'))
  assert.notEqual(
    pi.started[1]?.secretEnv?.MEXERICA_VIDEO_DECODER_KEY,
    env.MEXERICA_VIDEO_DECODER_KEY,
  )
  await wrapped.stop()
  assert.equal(
    (
      await ask('/frames', 'clip', { key: pi.started[1]?.secretEnv?.MEXERICA_VIDEO_DECODER_KEY })
    )[0],
    401,
  )
  assert.equal(seen.length, before)
})

test('the app gives its agents that decoder', () => {
  const source = readFileSync(new URL('../local-runtime/index.ts', import.meta.url), 'utf8')

  assert.match(source, /piVideo\.wrap\(new OpenabProcess\(\)\)/u)
})
