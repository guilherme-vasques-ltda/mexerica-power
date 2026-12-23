import { openMicrophoneStream } from '../microphone.ts'
import { RELAY_FRAME_BYTES, RELAY_RATE } from '../relay-contract.ts'

/** Turns the microphone into 40 ms PCM16 frames at the context's 24 kHz, in the audio thread. */
export const WORKLET = `
class MexericaPcm16 extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Int16Array(${RELAY_FRAME_BYTES / 2})
    this.at = 0
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]))
      this.frame[this.at++] = s < 0 ? s * 0x8000 : s * 0x7fff
      if (this.at === this.frame.length) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer])
        this.frame = new Int16Array(${RELAY_FRAME_BYTES / 2})
        this.at = 0
      }
    }
    return true
  }
}
registerProcessor('mexerica-pcm16', MexericaPcm16)
`

/** PCM16 LE mono as the samples Web Audio plays. */
export function pcm16ToFloat(pcm: Uint8Array): Float32Array {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  const samples = new Float32Array(Math.floor(pcm.byteLength / 2))

  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 0x8000

  return samples
}

/** How far ahead the next chunk starts. */
const LEAD_S = 0.05

/** The least time between two played reports: the server ends a call that sends more than 10/s. */
export const REPORT_MS = 125

/** Runs a task after a delay and returns how to cancel it; a test passes its own clock. */
export type Schedule = (task: () => void, ms: number) => () => void
const later: Schedule = (task, ms) => {
  const timer = setTimeout(task, ms)

  return () => clearTimeout(timer)
}

type Source = {
  buffer: AudioBuffer | null
  onended: (() => void) | null
  connect: (node: AudioNode) => unknown
  start: (when: number) => void
  stop: () => void
}

/** The parts of an AudioContext the player uses, so a test can play without sound. */
export type PlayerContext = {
  currentTime: number
  destination: AudioNode
  createBuffer: (channels: number, length: number, rate: number) => AudioBuffer
  createBufferSource: () => Source
}

/**
 * The Bot's voice: a short queue of numbered chunks played back to back. Each finished chunk is
 * reported as played, never two reports within 125 ms: a report due sooner waits, and only the
 * latest one is sent when its time comes. A flush stops every chunk up to its number at once, so
 * the Bot goes quiet when the person speaks.
 */
export class RelayPlayer {
  private next = 0
  private flushed = 0
  private playing = new Map<Source, number>()
  private reportedAt = -Infinity
  private pending: { seq: number; ms: number } | null = null
  private cancelWait: (() => void) | null = null
  private readonly ctx: PlayerContext
  private readonly report: (seq: number, ms: number) => void
  private readonly now: () => number
  private readonly schedule: Schedule

  constructor(
    ctx: PlayerContext,
    report: (seq: number, ms: number) => void,
    now: () => number = () => Date.now(),
    schedule: Schedule = later,
  ) {
    this.ctx = ctx
    this.report = report
    this.now = now
    this.schedule = schedule
  }

  play(seq: number, pcm: Uint8Array) {
    const samples = pcm16ToFloat(pcm)

    if (seq <= this.flushed || samples.length === 0) return
    const buffer = this.ctx.createBuffer(1, samples.length, RELAY_RATE)
    const source = this.ctx.createBufferSource()
    const at = Math.max(this.ctx.currentTime + LEAD_S, this.next)
    const ms = Math.round((samples.length / RELAY_RATE) * 1000)

    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
    source.buffer = buffer
    source.connect(this.ctx.destination)
    source.onended = () => {
      if (this.playing.delete(source)) this.finished(seq, ms)
    }
    this.playing.set(source, seq)
    source.start(at)
    this.next = at + samples.length / RELAY_RATE
  }

  flush(seq: number) {
    this.flushed = Math.max(this.flushed, seq)
    for (const [source, chunk] of this.playing) {
      if (chunk > seq) continue
      this.playing.delete(source)
      source.onended = null
      source.stop()
    }
    if (this.playing.size === 0) this.next = 0
  }

  /** The call ended: a report still waiting is dropped. */
  stop() {
    this.cancelWait?.()
    this.cancelWait = null
    this.pending = null
  }

  private finished(seq: number, ms: number) {
    this.pending = { seq, ms }
    this.sendDue()
  }

  private sendDue() {
    if (!this.pending || this.cancelWait) return
    const wait = this.reportedAt + REPORT_MS - this.now()

    if (wait > 0) {
      this.cancelWait = this.schedule(() => {
        this.cancelWait = null
        this.sendDue()
      }, wait)

      return
    }
    const { seq, ms } = this.pending

    this.pending = null
    this.reportedAt = this.now()
    this.report(seq, ms)
  }
}

export type CallAudio = {
  player: Pick<RelayPlayer, 'play' | 'flush' | 'stop'>
  close: () => void
}

/**
 * How a call opens the microphone. Echo cancellation stays on: without it the Bot's own voice comes
 * back through the microphone and may be heard as a request of the person.
 */
export const CALL_MICROPHONE = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
} as const

/**
 * The microphone with the system's echo cancellation, and the speaker, on one 24 kHz context:
 * the browser resamples the microphone, and the frames leave as they are.
 */
export async function openCallAudio(
  onFrame: (pcm: Uint8Array) => void,
  report: (seq: number, ms: number) => void,
  gone: () => void,
): Promise<CallAudio> {
  const stream = await openMicrophoneStream(CALL_MICROPHONE, gone)
  const ctx = new AudioContext({ sampleRate: RELAY_RATE, latencyHint: 'interactive' })
  const close = () => {
    for (const track of stream.getTracks()) track.stop()
    void ctx.close().catch(() => undefined)
  }

  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))

    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const node = new AudioWorkletNode(ctx, 'mexerica-pcm16', { channelCount: 1 })
    const mute = ctx.createGain()

    mute.gain.value = 0
    node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => onFrame(new Uint8Array(event.data))
    ctx.createMediaStreamSource(stream).connect(node)
    // Kept pulling by the graph, silently: the microphone never plays back.
    node.connect(mute).connect(ctx.destination)
    await ctx.resume()

    const player = new RelayPlayer(ctx as unknown as PlayerContext, report)

    return {
      player,
      close: () => {
        node.port.onmessage = null
        player.stop()
        close()
      },
    }
  } catch (error) {
    close()
    throw error
  }
}
