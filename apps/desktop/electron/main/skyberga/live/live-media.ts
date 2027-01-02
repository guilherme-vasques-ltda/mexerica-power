// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  canSendLiveAudio,
  isVoiceConnectionConfig,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveAudioFacts,
  LiveConfig,
  LivePauseReason,
  LiveSnapshot,
  SkybergaGrant,
  VoiceConnectionConsent,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Audio, OpenAudio } from './live-audio.ts'
import { LiveAudioFault } from './live-audio.ts'
import { LiveFault, maxAudioBytes } from './live-transport.ts'
import type {
  Connect,
  Events,
  LiveTransport,
  Speaker,
  ToolCall,
  ToolReply,
} from './live-transport.ts'
import { readTool } from './live-tools-schema.ts'
import { createLiveVideo } from './live-video.ts'
import type { MaskedFrame } from './live-video.ts'

export type LiveOptions = {
  grant: () => SkybergaGrant | null
  consent?: (config: LiveConfig) => boolean
  blocked: (grant: SkybergaGrant, config: LiveConfig) => LivePauseReason | null
  connect: Connect
  connectVoiceConnection?: (
    grant: SkybergaGrant,
    config: LiveConfig,
    consent: VoiceConnectionConsent,
    signal: AbortSignal,
    events: Events,
  ) => Promise<LiveTransport>
  /** Waits for a new look at the keyboard, before anything is seen or heard. */
  ready?: () => Promise<unknown>
  openAudio: OpenAudio
  capture: (grant: SkybergaGrant, signal: AbortSignal) => Promise<MaskedFrame | null>
  /** Every line said, whole, before it is cut for the panel. */
  heard?: (speaker: Speaker, text: string) => void
  /** A question is on the bar, and speaking answers it. */
  asking?: () => boolean
  tool: (
    snapshot: LiveSnapshot,
    grant: SkybergaGrant,
    call: ToolCall,
    signal: AbortSignal,
  ) => Promise<ToolReply>
  cancelTools: (grant: SkybergaGrant) => void
  /** The person's cap per session, in cents. */
  capCents?: () => number | undefined
  now?: () => number
}
export type Media = {
  transport?: LiveTransport
  audio?: Audio
  timer?: ReturnType<typeof setInterval>
  clearVideo?: () => void
}
type Options = {
  connect: Connect
  openAudio: OpenAudio
  capture: (signal: AbortSignal) => Promise<MaskedFrame | null>
  tool: (call: ToolCall) => Promise<ToolReply>
  check: () => boolean
  current: () => boolean
  admitted: () => LiveAudioFacts | null
  snapshot: () => LiveSnapshot
  speaking: (value: boolean) => void
  interrupt: () => void
  pause: (reason: LivePauseReason) => void
  frameSent: () => void
  muted: () => boolean
  caption: (speaker: Speaker, text: string) => void
  duplexUsage: NonNullable<Events['duplexUsage']>
  previous?: string
  remember: NonNullable<Events['remember']>
  connected: () => void
  now: () => number
}

/** The limit of one picture per second, plus the time to take it. The result never waits longer. */
const AFTER_STEP_MS = 1300

export async function connectMedia(
  media: Media,
  config: LiveConfig,
  signal: AbortSignal,
  options: Options,
) {
  let done = true
  let drained = true
  const ended = () => {
    if (done && drained && options.current()) options.speaking(false)
  }

  const direct = isVoiceConnectionConfig(config)

  if (config.voiceEnabled && !direct) {
    let audio: Audio

    try {
      audio = await options.openAudio(signal, {
        audio(bytes) {
          try {
            if (
              bytes.length > 0 &&
              bytes.length <= maxAudioBytes &&
              bytes.length % 2 === 0 &&
              canSendLiveAudio(options.snapshot(), options.admitted())
            )
              media.transport?.audio(bytes)
          } finally {
            bytes.fill(0)
          }
        },
        voice: options.interrupt,
        drained() {
          drained = true
          ended()
        },
        secure: () => options.pause('secure_input'),
        lost: options.pause,
      })
    } catch (error) {
      if (signal.aborted || error instanceof LiveAudioFault) throw error
      throw new LiveAudioFault('live_audio_failed')
    }

    if (!options.check()) {
      audio.close()

      return null
    }
    media.audio = audio
  }
  const shown: { video?: ReturnType<typeof createLiveVideo> } = {}
  const transport = await options.connect(config, signal, {
    audio(bytes) {
      try {
        if (
          !media.audio ||
          !options.check() ||
          !options.snapshot().broadcast.active ||
          !media.audio.play(bytes)
        )
          return
        done = false
        drained = false
        options.speaking(true)
      } finally {
        bytes.fill(0)
      }
    },
    voice: options.interrupt,
    done() {
      done = true
      ended()
    },
    disconnected: (reason) => options.pause(reason ?? 'provider_disconnected'),
    speaking(value) {
      if (options.check()) options.speaking(value)
    },
    async tool(call) {
      const outcome = await options.tool(call)

      // The model reads the result with the last picture it got, so the new one goes first.
      if (config.videoEnabled && !readTool(call.tool)) {
        await shown.video?.settled(AFTER_STEP_MS, signal)
      }

      return outcome
    },
    caption: options.caption,
    duplexUsage: options.duplexUsage,
    previous: options.previous,
    remember: options.remember,
  })

  if (!options.check()) {
    transport.close()

    return null
  }
  media.transport = transport
  options.connected()
  if (direct) {
    const audio = transport.directAudio

    if (!audio) throw new LiveFault('openai_live_disconnected')

    return () => {
      if (signal.aborted || !options.check()) return
      media.timer = setInterval(options.check, 100)
      media.timer.unref()
      audio.activate()
    }
  }
  const pictures = createLiveVideo(
    options.snapshot,
    options.admitted,
    options.capture,
    (bytes) => transport.frame(bytes),
    options.frameSent,
    options.now,
  )

  shown.video = pictures
  media.clearVideo = () => pictures.clear()

  return () => {
    if (signal.aborted || !options.current()) return
    media.audio?.mute(options.muted())
    if (signal.aborted || !options.current()) return
    media.timer = setInterval(() => {
      if (options.check() && config.videoEnabled)
        // One frame that fails is skipped: Live waits for the next one instead of pausing.
        void pictures.tick(signal).catch(() => undefined)
    }, 100)
    media.timer.unref()
  }
}
