// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { pcmRate, playbackRate } from '../../../main/skyberga/live/live-transport.ts'
import type { PcmCommand, PcmEvent } from '../../../main/skyberga/live/voice-media-wire.ts'

export async function startPcm(send: (event: PcmEvent) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
    video: false,
  })
  const context = new AudioContext({ sampleRate: pcmRate, latencyHint: 'interactive' })
  const playing = new Set<AudioBufferSourceNode>()
  let next = 0
  let heard = false
  let muted = true
  let ready = false
  let mic = 0
  let last = 0
  let watchdog: ReturnType<typeof setTimeout>
  const failed = () => send({ type: 'failed' })
  const stop = () => {
    for (const source of playing) {
      source.onended = null
      source.stop()
    }
    playing.clear()
    next = 0
  }

  for (const track of stream.getTracks()) track.onended = failed
  const input = context.createScriptProcessor(512, 1, 1)

  input.onaudioprocess = ({ inputBuffer }) => {
    clearTimeout(watchdog)
    watchdog = setTimeout(failed, 3000)
    if (!ready) {
      ready = true

      return send({ type: 'ready' })
    }
    if (muted) return
    const samples = inputBuffer.getChannelData(0)
    const pcm = new Int16Array(samples.length)
    let energy = 0

    for (const [index, sample] of samples.entries()) {
      const value = Math.max(-1, Math.min(1, sample))

      pcm[index] = value < 0 ? value * 32768 : value * 32767
      energy += value * value
    }
    const speech = energy / samples.length > 0.0025

    if (speech && !heard && playing.size > 0) {
      stop()
      send({ type: 'voice' })
    }
    heard = speech
    send({ type: 'audio', bytes: new Uint8Array(pcm.buffer), id: mic })
    pcm.fill(0)
  }
  context.createMediaStreamSource(stream).connect(input)
  input.connect(context.destination)
  await context.resume()

  return (command: PcmCommand) => {
    if (command.type === 'mute') {
      muted = command.value
      mic = command.id
      heard = false

      return
    }
    if (command.type === 'flush') {
      stop()

      return send({ type: 'flushed', id: command.id })
    }
    const { bytes, id } = command
    const buffer = context.createBuffer(1, bytes.length / 2, playbackRate)
    const channel = buffer.getChannelData(0)
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

    for (let i = 0; i < channel.length; i++) channel[i] = data.getInt16(2 * i, true) / 32768
    bytes.fill(0)
    const source = context.createBufferSource()

    source.buffer = buffer
    source.connect(context.destination)
    playing.add(source)
    last = id
    source.onended = () => {
      if (playing.delete(source) && !playing.size) send({ type: 'drained', id: last })
    }
    const at = Math.max(context.currentTime, next)

    source.start(at)
    next = at + buffer.duration
  }
}
