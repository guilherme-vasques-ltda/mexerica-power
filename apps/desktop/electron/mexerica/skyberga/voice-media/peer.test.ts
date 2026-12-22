// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startVoiceMedia } from './peer.ts'
import type { VoiceMediaEvent } from '../../../main/skyberga/live/voice-media-wire.ts'

const offer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
const pause = () => new Promise<void>((resolve) => setImmediate(resolve))

class Track extends EventTarget {
  kind = 'audio'
  enabled = true
  stopped = false

  stop() {
    this.stopped = true
  }
}

function fixture() {
  const sent: string[] = []
  const messages: VoiceMediaEvent[] = []
  const labels: string[] = []
  const mic = new Track()
  const remote = new Track()
  const playing = { count: 0, muted: false, srcObject: null as unknown }
  const channel = new (class extends EventTarget {
    readyState = 'open'
    send(message: string) {
      sent.push(message)
    }
    close() {
      this.readyState = 'closed'
    }
  })()
  const peer = new (class extends EventTarget {
    iceGatheringState = 'complete'
    connectionState = 'new'
    localDescription = { sdp: offer }
    createDataChannel(label: string) {
      labels.push(label)

      return channel
    }
    addTrack(track: unknown) {
      assert.equal(track, mic)
      assert.equal(mic.enabled, false)
    }
    async createOffer() {
      return { sdp: offer, type: 'offer' }
    }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    close() {
      this.connectionState = 'closed'
    }
  })()
  const stream = { getTracks: () => [mic], getAudioTracks: () => [mic] }
  const context = {
    createAnalyser: () => ({ fftSize: 4, getFloatTimeDomainData() {} }),
    createMediaStreamSource: () => ({ connect() {} }),
    close: async () => {},
  }
  const control = startVoiceMedia((event) => messages.push(event), {
    connection: () => peer,
    microphone: async () => stream,
    speaker: () => ({
      get muted() {
        return playing.muted
      },
      set muted(value: boolean) {
        playing.muted = value
      },
      set srcObject(value: unknown) {
        playing.srcObject = value
      },
      play: async () => {
        playing.count++
      },
      pause: () => {
        playing.count--
      },
    }),
    audioContext: () => context,
    stream: (track: unknown) => ({ track }),
    now: () => 10,
  } as unknown as NonNullable<Parameters<typeof startVoiceMedia>[1]>)
  const provider = (type: string) =>
    channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type }) }))
  const ready = async () => {
    await pause()
    control({ type: 'answer', sdp: offer })
    peer.connectionState = 'connected'
    peer.dispatchEvent(new Event('connectionstatechange'))
    peer.dispatchEvent(Object.assign(new Event('track'), { track: remote }))
    provider('session.started')
  }

  return { messages, labels, sent, mic, channel, peer, playing, control, provider, ready }
}

test('direct media waits for controller activation, stops tracks before session.close, and honors ack', async () => {
  const f = fixture()

  await f.ready()
  assert.deepEqual(f.labels, ['oai-events'])
  assert.deepEqual(
    f.messages.map(({ type }) => type),
    ['offer', 'ready'],
  )
  assert.equal(f.mic.enabled, false)
  assert.equal(f.playing.count, 0)
  f.control({ type: 'activate', remainingMs: 15_000 })
  assert.equal(f.mic.enabled, true)
  assert.equal(f.playing.count, 1)
  f.control({ type: 'close' })
  assert.equal(f.mic.stopped, true)
  assert.equal(f.playing.muted, true)
  assert.equal(f.playing.srcObject, null)
  assert.deepEqual(
    f.sent.map((each) => JSON.parse(each)),
    [{ type: 'session.close' }],
  )
  assert.equal(f.peer.connectionState, 'connected')
  f.provider('session.closed')
  assert.equal(f.peer.connectionState, 'closed')
  assert.deepEqual(f.messages.at(-1), { type: 'closed' })
})

test('no acknowledgement still destroys the data channel and peer at the short close deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fixture()

  await f.ready()
  f.control({ type: 'activate', remainingMs: 15_000 })
  f.control({ type: 'close' })
  t.mock.timers.tick(749)
  assert.equal(f.peer.connectionState, 'connected')
  assert.equal(f.mic.stopped, true)
  t.mock.timers.tick(1)
  assert.equal(f.peer.connectionState, 'closed')
  assert.equal(f.channel.readyState, 'closed')
  assert.deepEqual(f.messages.at(-1), { type: 'finished' })
})

test('renderer watchdog stops the microphone even when main stops sending renewals', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fixture()

  await f.ready()
  f.control({ type: 'activate', remainingMs: 5000 })
  t.mock.timers.tick(3000)
  f.control({ type: 'renew', remainingMs: 4000 })
  t.mock.timers.tick(3000)
  assert.equal(f.mic.stopped, false)
  t.mock.timers.tick(1000)
  assert.equal(f.mic.stopped, true)
  assert.equal(f.playing.srcObject, null)
  assert.deepEqual(
    f.sent.map((each) => JSON.parse(each)),
    [{ type: 'session.close' }],
  )
  t.mock.timers.tick(750)
  assert.equal(f.peer.connectionState, 'closed')
})
