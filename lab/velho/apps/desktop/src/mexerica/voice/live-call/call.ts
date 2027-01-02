import { isMicrophoneMissing } from '../microphone.ts'

import type { Pace } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { RelayAppMessage, RelayCallRequest, RelayEvent } from '../relay-contract'
import type { CallAudio } from './audio'
import type { CallEnd, CallState } from './state'

export type { CallEnd, CallState } from './state'

/** The window's side of the main process: the session token and the socket stay there. */
export type CallBridge = {
  start: (key: string, request: RelayCallRequest) => Promise<void>
  send: (key: string, message: RelayAppMessage) => Promise<void>
  hangup: (key: string) => Promise<void>
  events: (listener: (key: string, event: RelayEvent) => void) => () => void
}

export type CallOptions = {
  request: RelayCallRequest
  bridge: CallBridge
  openAudio: (
    onFrame: (pcm: Uint8Array) => void,
    report: (seq: number, ms: number) => void,
    gone: () => void,
  ) => Promise<CallAudio>
  onChange: (state: CallState) => void
  destination?: string
  key?: string
}

/**
 * One live call through the server: the microphone opens only on the server's ready, goes out
 * only while the call is live and not muted, the Bot's voice plays as it comes, and the call shows
 * its phase, warnings and end. A call the server refuses never opens the microphone.
 */
export class LiveCall {
  private state: CallState
  private audio: CallAudio | undefined
  private opening = false
  /** The Bot's voice that came while the speaker was still opening, played once it is open. */
  private early: Extract<RelayEvent, { type: 'audio' | 'flush' }>[] = []
  private paceApplied: (() => void) | undefined
  private unsubscribe = () => {}
  private readonly key: string
  private readonly options: CallOptions

  constructor(options: CallOptions) {
    this.options = options
    this.key = options.key ?? crypto.randomUUID()
    this.state = {
      sessionId: options.request.sessionId,
      teamId: options.request.teamId,
      destination: options.destination,
      provider: options.request.provider,
      phase: 'connecting',
      muted: false,
      card: false,
    }
  }

  get current() {
    return this.state
  }

  private get over() {
    return this.state.phase === 'ended'
  }

  async start() {
    const { bridge } = this.options

    this.unsubscribe = bridge.events((key, event) => {
      if (key === this.key) this.received(event)
    })
    try {
      await bridge.start(this.key, this.options.request)
    } catch (error) {
      if (!this.over) this.finish('other', error)
    }
  }

  /** The server is ready: only now, never on a phase alone, does this device open the microphone. */
  private async openDevice() {
    if (this.opening || this.over) return
    this.opening = true
    const { bridge } = this.options

    try {
      const audio = await this.options.openAudio(
        (pcm) => this.frame(pcm),
        (seq, ms) => void bridge.send(this.key, { type: 'played', seq, ms }).catch(() => undefined),
        () => this.lostMicrophone('microphone_missing'),
      )

      if (this.over) return audio.close()
      this.audio = audio
      for (const event of this.early.splice(0)) this.toSpeaker(event)
    } catch (cause) {
      this.lostMicrophone(isMicrophoneMissing(cause) ? 'microphone_missing' : 'microphone')
    }
  }

  /** Without a microphone the Bot hears nothing: the call ends here and on the server. */
  private lostMicrophone(reason: 'microphone' | 'microphone_missing') {
    if (this.over) return
    void this.options.bridge.hangup(this.key).catch(() => undefined)
    this.finish(reason)
  }

  private toSpeaker(event: Extract<RelayEvent, { type: 'audio' | 'flush' }>) {
    if (!this.audio) this.early.push(event)
    else if (event.type === 'audio') this.audio.player.play(event.seq, event.pcm)
    else this.audio.player.flush(event.seq)
  }

  setMuted(muted: boolean) {
    if (this.over || this.state.muted === muted) return
    this.set({ muted })
    void this.options.bridge.send(this.key, { type: 'mute', on: muted }).catch(() => undefined)
  }

  /** Asks for a pace; `applied` runs only once the server says the voice took it. */
  setPace(value: Pace, applied?: () => void) {
    const { pace, phase } = this.state

    if (phase !== 'live' || !pace || pace.asked || pace.current === value) return
    this.paceApplied = applied
    this.set({ pace: { current: pace.current, asked: value } })
    this.options.bridge
      .send(this.key, { type: 'pace', value })
      .catch(() => this.paceAnswered(value, false))
  }

  private paceAnswered(value: Pace, applied: boolean) {
    const { pace } = this.state

    if (this.over || !pace) return
    // A late answer to a pace asked for before: the one asked for now still waits for its own.
    if (pace.asked && pace.asked !== value) {
      if (applied) this.set({ pace: { current: value, asked: pace.asked } })

      return
    }
    this.set({ pace: applied ? { current: value } : { current: pace.current, refused: true } })
    if (!applied) return
    this.paceApplied?.()
    this.paceApplied = undefined
  }

  /** The person hangs up: the server ends the call, and this window stops at once. */
  end() {
    if (this.over) return
    const closed = this.options.bridge.hangup(this.key).catch(() => undefined)

    this.finish('hangup')

    return closed
  }

  private frame(pcm: Uint8Array) {
    if (this.state.phase !== 'live' || this.state.muted) return
    void this.options.bridge.send(this.key, { type: 'audio', pcm }).catch(() => undefined)
  }

  private received(event: RelayEvent) {
    if (this.over) return
    switch (event.type) {
      case 'ready':
        if (event.destination) this.set({ destination: event.destination })
        if (event.pace) this.set({ pace: { current: event.pace } })

        return void this.openDevice()
      case 'pace':
        return this.paceAnswered(event.value, event.applied)
      case 'phase':
        return this.set({ phase: event.name })
      case 'audio':
      case 'flush':
        return this.toSpeaker(event)
      case 'card':
        return this.set({ card: true })
      case 'ending':
        return this.set({ ending: { reason: event.reason, inSeconds: event.inSeconds } })
      case 'ending_cancelled':
        return this.set({ ending: undefined })
      case 'ended':
        return this.finish(event.reason)
      default:
        return undefined
    }
  }

  private finish(ended: CallEnd, error?: unknown) {
    if (this.over) return
    this.unsubscribe()
    this.audio?.close()
    this.audio = undefined
    this.early = []
    this.set({ phase: 'ended', ended, ending: undefined, ...(error ? { error } : {}) })
  }

  private set(change: Partial<CallState>) {
    this.state = { ...this.state, ...change }
    this.options.onChange(this.state)
  }
}
