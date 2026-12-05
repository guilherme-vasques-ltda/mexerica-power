import { ResponseWait } from './events.ts'
import { botUpdateItem, CallOperator, toolOutputItem } from './operator.ts'

import type { ProviderEvent } from './operator.ts'
import type { CallOptions, CallState } from './state.ts'
import type { RealtimeLimits } from '../realtime-contract'

export type { CallOptions, CallPhase, CallState } from './state.ts'

/** How long a goodbye may play, and a broken connection may last, before the call ends anyway. */
const GOODBYE_MS = 4000
const DROP_MS = 5000

/**
 * A live call with OpenAI over WebRTC, its events and the operator's tools on the data channel.
 * The person's key never reaches this window: the main process opens it with a short credential.
 */
export class LiveCall {
  private pc: RTCPeerConnection | null = null
  private events: RTCDataChannel | null = null
  private stream: MediaStream | null = null
  private audio: HTMLAudioElement | null = null
  private operator: CallOperator
  private state: CallState
  private personSpeaking = false
  private wait = new ResponseWait()
  /** A response the call asked for was refused: what it would have said is told once more. */
  private retell = false
  private pending: string[] = []
  private timers: ReturnType<typeof setTimeout>[] = []
  private silence: ReturnType<typeof setInterval> | null = null
  private dropTimer: ReturnType<typeof setTimeout> | null = null
  private lastActivity = Date.now()

  private options: CallOptions

  constructor(options: CallOptions) {
    this.options = options
    this.operator = new CallOperator(options.bridge)
    this.state = {
      sessionId: options.sessionId,
      phase: 'connecting',
      muted: false,
      botWorking: options.bridge.conversation().working,
    }
  }

  get current(): CallState {
    return this.state
  }

  private get over() {
    return this.state.phase === 'ended' || this.state.phase === 'failed'
  }

  private set(change: Partial<CallState>) {
    if (this.over && change.phase === undefined) return
    this.state = { ...this.state, ...change }
    this.options.onChange(this.state)
  }

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (this.over) return this.release()
      const pc = new RTCPeerConnection()

      this.pc = pc
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = !this.state.muted
        pc.addTrack(track, this.stream)
      }
      const audio = new Audio()

      audio.autoplay = true
      this.audio = audio
      pc.ontrack = (event) => {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track])
      }
      pc.onconnectionstatechange = () => this.connectionChanged(pc.connectionState)
      const events = pc.createDataChannel('oai-events')

      this.events = events
      events.onopen = () => this.opened()
      events.onmessage = (event) => {
        if (typeof event.data === 'string') this.received(event.data)
      }
      const offer = await pc.createOffer()

      await pc.setLocalDescription(offer)
      const answer = await window.api.mexericaLiveCallConnect(
        this.options.provider,
        { ...this.options.choice, language: this.options.language },
        offer.sdp ?? '',
      )

      if (this.over) return
      await pc.setRemoteDescription({ type: 'answer', sdp: answer.answerSdp })
      this.armLimits(answer.limits)
    } catch (error) {
      this.fail('failed', error)
    }
  }

  setMuted(muted: boolean) {
    for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = !muted
    this.set({ muted })
  }

  /** The conversation changed: the Bot may have answered or asked for an approval. */
  conversationChanged() {
    this.operator.observe()
    if (this.over || this.state.phase === 'connecting') return
    const working = this.options.bridge.conversation().working

    if (working !== this.state.botWorking) this.set({ botWorking: working })
    const updates = this.operator.updates()

    if (updates.length === 0) return
    this.lastActivity = Date.now()
    this.pending.push(...updates)
    this.flush()
  }

  /** Hangs up: microphone, connection and audio are released at once. */
  end(because?: CallState['endedBecause']) {
    if (this.over) return
    this.teardown()
    this.set({ phase: 'ended', endedBecause: because })
  }

  private fail(because: 'failed' | 'dropped', error?: unknown) {
    if (this.over) return
    this.teardown()
    this.set({ phase: 'failed', endedBecause: because, error })
  }

  private teardown() {
    for (const timer of this.timers) clearTimeout(timer)
    this.timers = []
    if (this.silence) clearInterval(this.silence)
    if (this.dropTimer) clearTimeout(this.dropTimer)
    this.events?.close()
    this.pc?.close()
    this.events = null
    this.pc = null
    this.release()
    if (this.audio) {
      this.audio.srcObject = null
      this.audio = null
    }
  }

  private release() {
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
  }

  private armLimits(limits: RealtimeLimits) {
    this.timers.push(setTimeout(() => this.end('limit'), limits.maxCallSeconds * 1000))
    this.lastActivity = Date.now()
    this.silence = setInterval(() => {
      const quiet =
        !this.personSpeaking &&
        !this.wait.busy &&
        this.state.phase !== 'speaking' &&
        !this.state.botWorking

      if (quiet && Date.now() - this.lastActivity > limits.silenceSeconds * 1000)
        this.end('silence')
      if (!quiet) this.lastActivity = Date.now()
    }, 1000)
  }

  private connectionChanged(state: RTCPeerConnectionState) {
    if (this.over) return
    if (state === 'connected' && this.dropTimer) {
      clearTimeout(this.dropTimer)
      this.dropTimer = null
    }
    if (state === 'disconnected' && !this.dropTimer) {
      this.dropTimer = setTimeout(() => this.fail('dropped'), DROP_MS)
    }
    if (state === 'failed') this.fail('dropped')
  }

  private opened() {
    if (this.over) return
    this.set({ phase: 'listening' })
    this.conversationChanged()
  }

  private send(event: object) {
    if (this.events?.readyState === 'open') this.events.send(JSON.stringify(event))
  }

  /** Bot updates wait until nobody is talking, so they never cut the person or the voice off. */
  private flush() {
    if (this.over || this.personSpeaking || this.wait.busy || this.operator.endRequested) return
    if (this.events?.readyState !== 'open') return
    const next = this.pending.splice(0)

    if (next.length === 0 && !this.retell) return
    if (next.length > 0) this.send(botUpdateItem(next.join('\n\n')))
    this.retell = false
    this.ask(this.operator.botUpdateResponse())
  }

  private ask(response: object) {
    this.wait.requested()
    this.send(response)
  }

  /** A provider error, by its category only: the call stops waiting, and ends when it cannot go on. */
  private providerError(event: ProviderEvent) {
    const { end, lost } = this.wait.failed(event)

    if (end) return this.fail('dropped')
    this.operator.refused()
    this.retell ||= lost
    this.lastActivity = Date.now()
    this.flush()
  }

  private received(data: string) {
    if (this.over) return
    let event: ProviderEvent

    try {
      event = JSON.parse(data) as ProviderEvent
    } catch {
      return
    }
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        this.operator.speaking()
        this.personSpeaking = true
        this.lastActivity = Date.now()
        if (this.state.phase === 'speaking') this.set({ phase: 'listening' })
        break
      case 'input_audio_buffer.speech_stopped':
        this.personSpeaking = false
        this.lastActivity = Date.now()
        break
      case 'input_audio_buffer.committed':
        if (!this.state.muted) this.operator.heard()
        break
      case 'response.created':
        this.wait.created()
        this.operator.responseStarted(event.response)
        break
      case 'output_audio_buffer.started':
        this.lastActivity = Date.now()
        this.set({ phase: 'speaking' })
        break
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        this.lastActivity = Date.now()
        if (this.state.phase === 'ending') this.end()
        else if (this.state.phase === 'speaking') this.set({ phase: 'listening' })
        break
      case 'response.done':
        this.wait.done()
        this.responseDone(event)
        break
      case 'error':
        this.providerError(event)
        break
      case undefined:
      default:
        // Anything else is not read.
        break
    }
  }

  private responseDone(event: ProviderEvent) {
    const calls = this.operator.callsOf(event.response)

    for (const call of calls) {
      this.send(toolOutputItem(call.callId, this.operator.run(call.name, call.args)))
    }
    if (this.operator.endRequested) {
      this.set({ phase: 'ending' })
      this.timers.push(setTimeout(() => this.end(), GOODBYE_MS))

      return
    }
    if (calls.length > 0) return this.ask(this.operator.continueResponse(calls))
    this.flush()
  }
}
