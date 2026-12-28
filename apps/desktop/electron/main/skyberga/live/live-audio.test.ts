// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { openLiveAudioHost, withMicrophonePermission } from './live-audio.ts'
import type { AudioEvents } from './live-audio.ts'

const skip = process.platform === 'win32'
const events: AudioEvents = {
  audio: () => assert.fail('audio was not admitted'),
  voice: () => {},
  drained: () => {},
  secure: () => {},
  lost: () => assert.fail('unexpected audio loss'),
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

async function host(t: TestContext, source: string) {
  const dir = await mkdtemp(join(tmpdir(), 'skyberga-audio-test-'))

  t.after(() => rm(dir, { force: true, recursive: true }))
  const executable = join(dir, 'audio-host')

  await writeFile(
    executable,
    `#!/usr/bin/env node
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n')
${source}
`,
    { mode: 0o700 },
  )

  return executable
}

test('only macOS denying or restricting capture is a permission failure', async () => {
  let status = 'granted'
  let allowed = true
  let asked = 0
  let opened = 0
  const open = withMicrophonePermission(
    {
      getMediaAccessStatus: () => status,
      askForMediaAccess: async () => {
        asked++

        return allowed
      },
    },
    async () => {
      opened++

      return { play: () => true, async interrupt() {}, mute() {}, close() {} }
    },
  )
  const call = () => open(new AbortController().signal, events)

  await call()
  for (status of ['denied', 'restricted'])
    await assert.rejects(call(), { code: 'live_mic_permission_denied' })
  assert.deepEqual([asked, opened], [0, 1])
  status = 'not-determined'
  allowed = false
  await assert.rejects(call(), { code: 'live_mic_permission_denied' })
  allowed = true
  await call()
  assert.deepEqual([asked, opened], [2, 2])
})

test('an abandoned permission prompt cannot open capture or report permission denial', async () => {
  const controller = new AbortController()
  const { promise, resolve } = deferred<boolean>()
  const open = withMicrophonePermission(
    {
      getMediaAccessStatus: () => 'not-determined',
      askForMediaAccess: () => promise,
    },
    async () => assert.fail('cancelled mic was opened'),
  )
  const result = open(controller.signal, events)

  controller.abort()
  resolve(false)
  await assert.rejects(result, { name: 'AbortError' })
})

test(
  'opening, old ready and early audio do not signal readiness or leak probe bytes',
  { skip },
  async (t) => {
    const executable = await host(
      t,
      `const fs = require('node:fs')
send({ sampleReady: true })
send({ opening: true })
send({ ready: true })
send({ secure: true })
send({ audio: 'AQI=' })
setTimeout(() => {
  send({ sampleReady: true })
  send({ audio: 'AwQ=' })
  send({ secure: true })
}, 30)
require('node:readline').createInterface({ input: fs.createReadStream(null, {fd: 3}) }).on('line', (line) => {
  if (JSON.parse(line).mute === false) send({ audio: 'BQY=' })
})`,
    )
    const abort = new AbortController()
    const received = deferred<number[]>()
    const afterProbe = deferred<void>()
    let notices = 0

    t.after(() => abort.abort())
    const audio = await openLiveAudioHost(executable, abort.signal, {
      ...events,
      secure: () => {
        if (++notices === 2) afterProbe.resolve()
      },
      audio: (bytes) => received.resolve([...bytes]),
    })

    assert.ok(notices >= 1)
    await afterProbe.promise
    audio.mute(false)
    assert.deepEqual(await received.promise, [5, 6])
  },
)

test('native failure, first sample timeout and cancellation are distinct', { skip }, async (t) => {
  for (const [message, code] of [
    ['permission', 'live_mic_permission_denied'],
    ['unavailable', 'live_mic_unavailable'],
    ['internalError', 'live_audio_failed'],
  ] as const) {
    const executable = await host(t, `send({ failure: '${message}' })`)

    await assert.rejects(openLiveAudioHost(executable, new AbortController().signal, events), {
      code,
    })
  }

  const waiting = await host(
    t,
    'send({ sampleReady: true }); send({ opening: true }); send({ ready: true }); send({ secure: true }); setInterval(() => {}, 1000)',
  )
  const idle = await host(t, 'setInterval(() => {}, 1000)')
  const opening = deferred<void>()

  t.mock.timers.enable({ apis: ['setTimeout'] })
  const waitingReply = openLiveAudioHost(
    waiting,
    new AbortController().signal,
    { ...events, secure: opening.resolve },
    500,
  )
  const noSample = assert.rejects(waitingReply, {
    code: 'live_mic_unavailable',
  })

  await opening.promise
  t.mock.timers.tick(500)
  await noSample

  const noHost = assert.rejects(
    openLiveAudioHost(idle, new AbortController().signal, events, 100),
    {
      code: 'live_audio_failed',
    },
  )

  await Promise.resolve()
  t.mock.timers.tick(100)
  await noHost
  const abort = new AbortController()
  const pending = openLiveAudioHost(waiting, abort.signal, events)

  abort.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test(
  'process death after the first sample is reported once as local audio failure',
  { skip },
  async (t) => {
    const executable = await host(
      t,
      'send({ opening: true }); send({ sampleReady: true }); process.stdin.once("data", () => process.exit(1))',
    )
    const lost = deferred<void>()
    let losses = 0
    const audio = await openLiveAudioHost(executable, new AbortController().signal, {
      ...events,
      lost(reason) {
        losses++
        assert.equal(reason, 'audio_failed')
        lost.resolve()
      },
    })

    t.after(() => audio.close())
    audio.play(Uint8Array.of(5, 6))
    await lost.promise
    audio.close()
    assert.equal(losses, 1)
  },
)

test('an answer that arrives all at once reaches the sound helper whole', { skip }, async (t) => {
  const executable = await host(
    t,
    `send({ opening: true }); send({ sampleReady: true })
let played = 0
setTimeout(() => {
  require('node:readline').createInterface({ input: process.stdin }).on('line', () => {
    if (++played === 60) send({ drained: 0 })
  })
}, 200)`,
  )
  const drained = deferred<void>()
  const audio = await openLiveAudioHost(executable, new AbortController().signal, {
    ...events,
    drained: () => drained.resolve(),
  })

  t.after(() => audio.close())
  for (let part = 0; part < 60; part++) assert.equal(audio.play(new Uint8Array(4_800)), true)
  await drained.promise
})
