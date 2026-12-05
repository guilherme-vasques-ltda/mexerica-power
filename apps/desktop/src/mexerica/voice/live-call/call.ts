import { botUpdateItem, CallOperator, functionCalls, toolOutputItem } from './operator'

import type { CallBridge } from './operator'
import type { VoiceProvider } from '../contract'
import type { RealtimeChoice, RealtimeLimits } from '../realtime-contract'

export type CallPhase = 'connecting' | 'listening' | 'speaking' | 'ending' | 'ended' | 'failed'

export type CallState = {
  sessionId: string
  phase: CallPhase
  muted: boolean
  /** The Bot is working on something the call sent. */
  botWorking: boolean
  /** Why the call ended on its own, for the person to read. */
  endedBecause?: 'limit' | 'silence' | 'dropped' | 'failed'
  /** The raw failure, only for the app's error toast whitelist. */
  error?: unknown
}

export type CallOptions = {
  sessionId: string
  provider: VoiceProvider
  choice: RealtimeChoice
  language: string
  bridge: CallBridge
  onChange: (state: CallState) => void
}

/** How long a goodbye may play before the call hangs up anyway. */
const GOODBYE_MS = 4000
/** How long the connection may stay broken before the call gives up. */
const DROP_MS = 5000

type ProviderEvent = { type?: string; response?: unknown }

/**
 * A live call with OpenAI over WebRTC: the microphone and the model's voice flow straight between
 * this window and the provider; events and the operator's tools go over the data channel. The
 * person's key never reaches this window: the main process opens the call with a short credential.
 */
export class LiveCall {
  private pc: RTCPeerConnection | null = null
  private events: RTCDataChannel | null = null
  private stream: MediaStream | null = null
  private audio: HTMLAudioElement | null = null
  private operator: CallOperator
  private state: CallState
  private personSpeaking = false
  private responding = false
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
      for (const track of this.stream.getAudioTracks()) pc.addTrack(track, this.stream)
      this.setMuted(this.state.muted)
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
        !this.responding &&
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
    if (this.over || this.personSpeaking || this.responding || this.operator.endRequested) return
    const next = this.pending.splice(0)

    if (next.length === 0 || this.events?.readyState !== 'open') {
      this.pending.unshift(...next)

      return
    }
    this.send(botUpdateItem(next.join('\n\n')))
    this.responding = true
    this.send({ type: 'response.create' })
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
        this.responding = true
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
        this.responding = false
        this.responseDone(event)
        break
      case undefined:
      default:
        // Anything else, errors included, is not read: the provider's text may echo the credential.
        break
    }
  }

  private responseDone(event: ProviderEvent) {
    const calls = functionCalls(event.response)

    for (const call of calls) {
      this.send(toolOutputItem(call.callId, this.operator.run(call.name, call.args)))
    }
    if (this.operator.endRequested) {
      this.set({ phase: 'ending' })
      this.timers.push(setTimeout(() => this.end(), GOODBYE_MS))

      return
    }
    if (calls.length > 0) {
      this.responding = true
      this.send({ type: 'response.create' })

      return
    }
    this.flush()
  }
}
