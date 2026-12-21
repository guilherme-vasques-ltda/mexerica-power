// The words of Live mode, one entry per closed code of the contract. Every pause and every
// error has its own words, and none of them moves to another provider or another credential.
import { isLiveErrorFor } from '../../../../../packages/skyberga/src/v1.4.ts'

import type {
  LiveConfig,
  LiveCredentialSource,
  LiveError,
  LivePauseReason,
  LiveProvider,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import type { SkyKey } from './copy.ts'

export const LIVE_PROVIDER_COPY: Record<LiveProvider, { name: SkyKey; text: SkyKey }> = {
  gemini_live: {
    name: 'Gemini Live',
    text: 'Voice conversation by Google, with the screen at up to 1 frame per second.',
  },
  openai_realtime: {
    name: 'OpenAI Realtime',
    text: 'Voice conversation by OpenAI, with the screen at up to 1 frame per second.',
  },
  gemini_duplex: {
    name: 'Natural conversation (beta)',
    text: 'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.',
  },
  openai_live: {
    name: 'GPT-Live 1.2',
    text: 'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.',
  },
}

export const LIVE_CREDENTIAL_COPY: Record<
  LiveCredentialSource,
  { name: SkyKey; via: SkyKey; text: SkyKey }
> = {
  cloud: {
    name: 'Mexerica Cloud|live',
    via: 'through Mexerica Cloud',
    text: 'Mexerica Cloud issues a temporary credential. You need no key.',
  },
  byok: {
    name: 'Own key|live',
    via: 'with your own key',
    text: 'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.',
  },
  voice_connection: {
    name: 'Saved Voice connection',
    via: 'through your saved Voice connection',
    text: 'Reuse your OpenAI connection without entering the key again.',
  },
}

/** What a button inside a Live notice asks for. The panel reports it; nothing happens alone. */
export type LiveAction = 'continue' | 'unmute' | 'openSettings' | 'openScreenSettings' | 'end'

const CONTINUE: LiveAction[] = ['continue', 'end']

type PauseCopy = { title: SkyKey; line: SkyKey; actions: LiveAction[] }

const MIC_PERMISSION = {
  title: 'Live paused: microphone permission',
  line: 'Check microphone access for Mexerica in System Settings › Privacy & Security.',
  actions: CONTINUE,
} satisfies PauseCopy
const MIC_UNAVAILABLE = {
  title: 'Live paused: microphone not available',
  line: 'Check the input device in System Settings › Sound, then try again.',
  actions: CONTINUE,
} satisfies PauseCopy
const AUDIO_FAILED = {
  title: 'Live paused: audio failed on this Mac',
  line: 'Try again. If audio still fails, quit and reopen Mexerica.',
  actions: CONTINUE,
} satisfies PauseCopy

export const LIVE_PAUSE_COPY: Record<LivePauseReason, PauseCopy> = {
  protected_app: {
    title: 'Live paused: protected app',
    line: 'You are in a protected app. Here I neither listen nor look.',
    actions: CONTINUE,
  },
  secure_input: {
    title: 'Live paused: password field',
    line: 'A password field is in focus. Here I neither listen nor look.',
    actions: CONTINUE,
  },
  user_interrupted: {
    title: 'Live paused: you interrupted',
    line: 'I stopped speaking right away.',
    actions: CONTINUE,
  },
  mic_muted: {
    title: 'Live paused: microphone muted',
    line: 'With the microphone muted and no screen, nothing is live.',
    actions: ['unmute', 'end'],
  },
  mic_permission: MIC_PERMISSION,
  mic_unavailable: MIC_UNAVAILABLE,
  audio_failed: AUDIO_FAILED,
  window_lost: {
    title: 'Live paused: I lost the window',
    line: 'The window I was following closed or changed.',
    actions: CONTINUE,
  },
  screen_permission: {
    title: 'Live paused: Screen Recording is off',
    line: 'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.',
    actions: ['openScreenSettings', 'end'],
  },
  provider_disconnected: {
    title: 'Live paused: {provider} disconnected',
    line: 'The connection to {provider} dropped. I did not switch providers.',
    actions: CONTINUE,
  },
  consent_revoked: {
    title: 'Live paused: permission withdrawn',
    line: 'You withdrew the Live mode permission in Settings.',
    actions: ['openSettings', 'end'],
  },
  cost_cap: {
    title: 'Live paused: cost cap reached',
    line: 'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.',
    actions: ['openSettings', 'end'],
  },
  usage_unavailable: {
    title: 'Live paused: {provider} stopped reporting usage',
    line: 'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.',
    actions: CONTINUE,
  },
}

/** Natural conversation (beta) dropping, in words that agree with its name. */
export const LIVE_DUPLEX_DROP_COPY: (typeof LIVE_PAUSE_COPY)['provider_disconnected'] = {
  title: 'Live paused: Natural conversation (beta) disconnected',
  line: 'The connection to Natural conversation (beta) dropped. I did not switch providers.',
  actions: LIVE_PAUSE_COPY.provider_disconnected.actions,
}

/** A cost pause taken before the cap, so the next stretch does not pass it. */
export const LIVE_CAP_MARGIN_COPY: (typeof LIVE_PAUSE_COPY)['cost_cap'] = {
  title: 'Live paused: close to the cost cap',
  line: 'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.',
  actions: ['openSettings', 'end'],
}

type ErrorCopy = { title: SkyKey; lines: SkyKey[]; settings: boolean }

const NO_SWITCH: SkyKey = 'I did not switch providers or keys: that choice is yours alone.'
const STOPPED: SkyKey = 'Live stopped. The microphone and the screen are not being sent.'

/** The three ways one provider can fail, each with that provider's own words. */
function providerErrors(
  name: { missing: SkyKey; refused: SkyKey; dropped: SkyKey },
  ownKeyOnly = false,
) {
  return {
    missing_key: {
      title: name.missing,
      lines: [
        ownKeyOnly
          ? 'Add the key in Settings. This option works only with your own key.'
          : 'Add the key in Settings, or choose Mexerica Cloud there.',
        NO_SWITCH,
      ],
      settings: true,
    },
    invalid_key: {
      title: name.refused,
      lines: ['Check the key in Settings.', NO_SWITCH],
      settings: true,
    },
    disconnected: { title: name.dropped, lines: [STOPPED, NO_SWITCH], settings: false },
  } satisfies Record<string, ErrorCopy>
}

const GEMINI = providerErrors({
  missing: 'Gemini Live has no key',
  refused: 'Google refused the Gemini Live key',
  dropped: 'Gemini Live disconnected',
})
const OPENAI = providerErrors({
  missing: 'OpenAI Realtime has no key',
  refused: 'OpenAI refused the Realtime key',
  dropped: 'OpenAI Realtime disconnected',
})

const DUPLEX = providerErrors(
  {
    missing: 'Natural conversation (beta) has no key',
    refused: 'Google refused the key for Natural conversation (beta)',
    dropped: 'Natural conversation (beta) disconnected',
  },
  true,
)
const GPT_LIVE = providerErrors(
  {
    missing: 'GPT-Live 1.2 has no key',
    refused: 'OpenAI refused the GPT-Live 1.2 key',
    dropped: 'GPT-Live 1.2 disconnected',
  },
  true,
)

/** One entry per closed code: a new code is a compile error here until it has honest text. */
export const LIVE_ERROR_COPY: Record<LiveError, ErrorCopy> = {
  gemini_live_missing_key: GEMINI.missing_key,
  gemini_live_invalid_key: GEMINI.invalid_key,
  gemini_live_disconnected: GEMINI.disconnected,
  openai_realtime_missing_key: OPENAI.missing_key,
  openai_realtime_invalid_key: OPENAI.invalid_key,
  openai_realtime_disconnected: OPENAI.disconnected,
  gemini_duplex_missing_key: DUPLEX.missing_key,
  gemini_duplex_invalid_key: DUPLEX.invalid_key,
  gemini_duplex_disconnected: DUPLEX.disconnected,
  openai_live_missing_key: GPT_LIVE.missing_key,
  openai_live_invalid_key: GPT_LIVE.invalid_key,
  openai_live_disconnected: GPT_LIVE.disconnected,
  live_mic_permission_denied: {
    title: MIC_PERMISSION.title,
    lines: [MIC_PERMISSION.line],
    settings: false,
  },
  live_mic_unavailable: {
    title: MIC_UNAVAILABLE.title,
    lines: [MIC_UNAVAILABLE.line],
    settings: false,
  },
  live_audio_failed: {
    title: AUDIO_FAILED.title,
    lines: [AUDIO_FAILED.line],
    settings: false,
  },
  live_screen_unavailable: {
    title: 'The screen is not available for Live',
    lines: [
      'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.',
    ],
    settings: false,
  },
  live_protected_app: {
    title: 'This app is protected|live',
    lines: ['In this app I neither listen nor look. Nothing was sent.'],
    settings: false,
  },
  live_secure_input: {
    title: 'Password field in focus|live',
    lines: [
      'With a password field in focus I neither listen nor look. Leave the field and try again.',
    ],
    settings: false,
  },
  live_consent_revoked: {
    title: 'Live mode needs your permission',
    lines: [
      'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.',
    ],
    settings: true,
  },
  live_stale_generation: {
    title: 'That request is no longer valid|live',
    lines: ['The session changed while the request was on its way. Nothing was done.|live'],
    settings: false,
  },
  live_policy_denied: {
    title: 'Live mode is not allowed right now',
    lines: ['A Skyberga safety rule refused the request. Nothing was sent.'],
    settings: false,
  },
  live_cost_cap: {
    title: 'This session reached its cost cap',
    lines: ['Raise the cap in Settings › Skyberga, or start a new session.'],
    settings: true,
  },
  live_usage_unavailable: {
    title: 'Usage numbers stopped arriving',
    lines: [
      'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.',
    ],
    settings: false,
  },
  live_comm_error: {
    title: 'I lost the connection to the Mac|live',
    lines: [
      'I do not know whether the request arrived. If Live was on, end it with Stop or Esc twice.',
    ],
    settings: false,
  },
}

/**
 * The error to show for a stream with that config. One that names another provider, or a key
 * of a stream that uses no key, was not about this stream: it is shown as a lost connection,
 * never as that other provider failing.
 */
export function liveErrorFor(config: LiveConfig | null, error: LiveError): LiveError {
  if (config === null) return error.startsWith('live_') ? error : 'live_comm_error'

  return isLiveErrorFor(config, error) ? error : 'live_comm_error'
}
