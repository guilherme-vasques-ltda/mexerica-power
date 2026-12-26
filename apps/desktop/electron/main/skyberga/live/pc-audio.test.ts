// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'
import { VOICE_MEDIA_URL } from './voice-media-wire.ts'
import type { PcmCommand, PcmEvent } from './voice-media-wire.ts'

test('the PC microphone is muted until admitted, drops stale frames and closes on abort', async (t) => {
  const commands: PcmCommand[] = []
  const heard: number[] = []
  let loading!: () => void
  const ready = new Promise<void>((resolve) => {
    loading = resolve
  })
  let receive!: (event: unknown, message: PcmEvent) => void
  let destroyed = false
  let revoked = false
  let drained = 0
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: {
      url: VOICE_MEDIA_URL,
      send: (_channel: string, command: PcmCommand) => commands.push(command),
    },
    ipc: {
      handle: (_channel: string, handle: typeof receive) => {
        receive = handle
      },
    },
    loadURL: async () => loading(),
  })
  const win = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true
    },
  })
  const session = new AbortController()
  const window = mock.module('./voice-media-window.ts', {
    namedExports: {
      createVoiceWindow: () => ({
        win,
        revoke: () => {
          revoked = true
        },
      }),
    },
  })

  t.after(() => window.restore())
  const { openPcAudio } = await import('./pc-audio.ts')
  const opening = openPcAudio(session.signal, {
    audio: (bytes) => heard.push(bytes[0]!),
    voice: () => {},
    secure: () => {},
    drained: () => drained++,
    lost: () => assert.fail('unexpected loss'),
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const sample = (id: number, source: unknown = event) => {
    const bytes = new Uint8Array(1024).fill(id + 1)

    receive(source, { type: 'audio', id, bytes })

    return bytes
  }

  await ready
  receive(event, { type: 'ready' })
  const audio = await opening

  sample(0)
  audio.mute(false)
  sample(1, { ...event, senderFrame: { ...contents.mainFrame } })
  assert.ok(sample(1).every((byte) => byte === 0))
  audio.mute(true)
  sample(2)
  audio.mute(false)
  sample(1)
  sample(3)
  assert.deepEqual(heard, [2, 4])
  assert.equal(audio.play(new Uint8Array(10)), true)
  const cut = audio.interrupt()

  assert.deepEqual(commands.at(-1), { type: 'flush', id: 2 })
  receive(event, { type: 'flushed', id: 2 })
  await cut
  receive(event, { type: 'drained', id: 1 })
  assert.equal(drained, 0)
  session.abort()
  sample(3)
  assert.deepEqual(heard, [2, 4])
  assert.ok(destroyed && revoked)
  assert.equal(audio.play(new Uint8Array(2)), false)
})
