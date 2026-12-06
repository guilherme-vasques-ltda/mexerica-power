import type { RelayAppMessage, RelayCallRequest, RelayEvent } from '../relay-contract'
import type { CallAudio } from './audio'
import type { CallEnd, CallState } from './state'

export type { CallEnd, CallPhase, CallState } from './state'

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
  ) => Promise<CallAudio>
  onChange: (state: CallState) => void
  key?: string
}

/**
 * One live call through the server: the microphone goes out only once the call is live and not
 * muted, the Bot's voice plays as it comes, and the call shows its phase, warnings and end.
 */
export class LiveCall {
  private state: CallState
  private audio: CallAudio | undefined
  private unsubscribe = () => {}
  private readonly key: string
  private readonly options: CallOptions

  constructor(options: CallOptions) {
    this.options = options
    this.key = options.key ?? crypto.randomUUID()
    this.state = {
      sessionId: options.request.sessionId,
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
      const audio = await this.options.openAudio(
        (pcm) => this.frame(pcm),
        (seq, ms) => void bridge.send(this.key, { type: 'played', seq, ms }).catch(() => undefined),
      )

      if (this.over) return audio.close()
      this.audio = audio
    } catch {
      return this.finish('microphone')
    }
    try {
      await bridge.start(this.key, this.options.request)
    } catch (error) {
      if (!this.over) this.finish('other', error)
    }
  }

  setMuted(muted: boolean) {
    if (this.over || this.state.muted === muted) return
    this.set({ muted })
    void this.options.bridge.send(this.key, { type: 'mute', on: muted }).catch(() => undefined)
  }

  /** The person hangs up: the server ends the call, and this window stops at once. */
  end() {
    if (this.over) return
    void this.options.bridge.hangup(this.key).catch(() => undefined)
    this.finish('hangup')
  }

  private frame(pcm: Uint8Array) {
    if (this.state.phase !== 'live' || this.state.muted) return
    void this.options.bridge.send(this.key, { type: 'audio', pcm }).catch(() => undefined)
  }

  private received(event: RelayEvent) {
    if (this.over) return
    switch (event.type) {
      case 'phase':
        return this.set({ phase: event.name })
      case 'audio':
        return this.audio?.player.play(event.seq, event.pcm)
      case 'flush':
        return this.audio?.player.flush(event.seq)
      case 'card':
        return this.set({ card: true })
      case 'ending':
        return this.set({ ending: { reason: event.reason, inSeconds: event.inSeconds } })
      case 'ending_cancelled':
        return this.set({ ending: undefined })
      case 'ended':
        return this.finish(event.reason)
      case 'ready':
      default:
        return undefined
    }
  }

  private finish(ended: CallEnd, error?: unknown) {
    if (this.over) return
    this.unsubscribe()
    this.audio?.close()
    this.audio = undefined
    this.set({ phase: 'ended', ended, ending: undefined, ...(error ? { error } : {}) })
  }

  private set(change: Partial<CallState>) {
    this.state = { ...this.state, ...change }
    this.options.onChange(this.state)
  }
}
