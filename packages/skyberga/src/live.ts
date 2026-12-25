import { canCapture } from './actions.ts'
import { isVoiceConnectionConsent } from './voice-connection.ts'
import type { VoiceConnectionOffer, VoiceConnectionScope } from './voice-connection.ts'
import {
  bool,
  counter,
  finite,
  literal,
  positive,
  record,
  refine,
  scope,
  union,
  type Infer,
} from './schema.ts'

export const LIVE_STATES = Object.freeze([
  'live_off',
  'live_connecting',
  'live_listening',
  'live_speaking',
  'live_paused',
] as const)
export const LIVE_PAUSE_REASONS = Object.freeze([
  'protected_app',
  'secure_input',
  'user_interrupted',
  'mic_muted',
  'mic_permission',
  'mic_unavailable',
  'audio_failed',
  'window_lost',
  'screen_permission',
  'provider_disconnected',
  'consent_revoked',
  'cost_cap',
  'usage_unavailable',
] as const)
export const LIVE_PROVIDERS = Object.freeze([
  'gemini_live',
  'openai_realtime',
  'gemini_duplex',
  'openai_live',
] as const)
/** Providers that run only with the person's own key: Mexerica Cloud never mints for them. */
export const LIVE_BYOK_ONLY: readonly string[] = Object.freeze(['gemini_duplex', 'openai_live'])
/** Providers that hear and speak, never see: the screen does not go to them. */
export const LIVE_VOICE_ONLY: readonly string[] = Object.freeze(['openai_live'])
export const LIVE_CREDENTIAL_SOURCES = Object.freeze(['cloud', 'byok', 'voice_connection'] as const)
export const LIVE_BARGE_IN_CAUSES = Object.freeze([
  'voice',
  'escape',
  'pointer',
  'keyboard',
  'manual',
] as const)

export const isLiveState = literal(...LIVE_STATES)
export const isLivePauseReason = literal(...LIVE_PAUSE_REASONS)
export const isLiveProvider = literal(...LIVE_PROVIDERS)
export const isLiveCredentialSource = literal(...LIVE_CREDENTIAL_SOURCES)
export const isLiveBargeInCause = literal(...LIVE_BARGE_IN_CAUSES)
export type LiveState = Infer<typeof isLiveState>
export type LivePauseReason = Infer<typeof isLivePauseReason>
export type LiveProvider = Infer<typeof isLiveProvider>
export type LiveCredentialSource = Infer<typeof isLiveCredentialSource>
export type LiveBargeInCause = Infer<typeof isLiveBargeInCause>

export const LIVE_MAX_FPS = 1
export const LIVE_BARGE_IN_BUDGET_MS = 50
const binding = { provider: isLiveProvider, credentialSource: isLiveCredentialSource }
const budget = refine(positive, (n) => n <= LIVE_BARGE_IN_BUDGET_MS)
export const isLiveConfig = refine(
  record(
    {
      ...binding,
      voiceEnabled: bool,
      videoEnabled: bool,
      maxFps: refine(finite, (n) => n >= 0 && n <= LIVE_MAX_FPS),
    },
    { bargeInBudgetMs: budget },
  ),
  (c) =>
    (c.voiceEnabled || c.videoEnabled) &&
    (!c.videoEnabled || c.maxFps > 0) &&
    (c.credentialSource === 'voice_connection'
      ? c.provider === 'openai_live' && c.voiceEnabled && !c.videoEnabled && c.maxFps === 0
      : !LIVE_BYOK_ONLY.includes(c.provider) || c.credentialSource === 'byok') &&
    (!LIVE_VOICE_ONLY.includes(c.provider) || !c.videoEnabled) &&
    // Full duplex runs on an unbroken audio stream.
    (c.provider !== 'gemini_duplex' || c.voiceEnabled),
)
export type LiveConfig = Infer<typeof isLiveConfig>
export const isVoiceConnectionConfig = (
  value: unknown,
): value is LiveConfig & { provider: 'openai_live'; credentialSource: 'voice_connection' } =>
  isLiveConfig(value) && value.credentialSource === 'voice_connection'

// Only timing has a default. Never fill in a provider, credential source or media permission.
export function resolveLiveConfig(value: unknown): Required<LiveConfig> | null {
  if (!isLiveConfig(value)) return null
  return { ...value, bargeInBudgetMs: value.bargeInBudgetMs ?? LIVE_BARGE_IN_BUDGET_MS }
}

const off = literal(false)
const on = literal(true)
const none = literal(null)
const silent = { active: off, micLive: off, screenLive: off, speaking: off }
const metrics = {
  // Retain real measurements even when a deadline was missed.
  lastBargeInMs: refine(finite, (n) => n >= 0),
  framesSent: counter,
  // The session's estimated spend, against its cap, in millionths of a dollar.
  liveMs: counter,
  spentMicroUsd: counter,
  capMicroUsd: counter,
}
const connected = {
  active: on,
  provider: isLiveProvider,
  pausedReason: none,
  micLive: bool,
  screenLive: bool,
}
export const isLiveBroadcastState = union(
  record({ ...silent, state: literal('live_off'), pausedReason: none, provider: none }, metrics),
  record(
    { ...silent, state: literal('live_connecting'), pausedReason: none, provider: isLiveProvider },
    metrics,
  ),
  record(
    {
      ...silent,
      state: literal('live_paused'),
      pausedReason: isLivePauseReason,
      provider: isLiveProvider,
    },
    // What continuing the session also puts back on the air. Left out, nothing comes back.
    { ...metrics, comesBack: literal('mic', 'screen', 'both') },
  ),
  refine(
    record({ ...connected, state: literal('live_listening'), speaking: off }, metrics),
    (s) => s.micLive || s.screenLive,
  ),
  record({ ...connected, state: literal('live_speaking'), speaking: on }, metrics),
)
export type LiveBroadcastState = Infer<typeof isLiveBroadcastState>

export const isLiveSnapshot = refine(
  record({
    ...scope,
    revision: counter,
    updatedAt: counter,
    config: union(isLiveConfig, none),
    broadcast: isLiveBroadcastState,
  }),
  ({ config, broadcast: b }) => {
    if (b.state === 'live_off') return config === null
    return (
      config !== null &&
      b.provider === config.provider &&
      (!(b.micLive || b.speaking) || config.voiceEnabled) &&
      (!b.screenLive || config.videoEnabled)
    )
  },
)
export type LiveSnapshot = Infer<typeof isLiveSnapshot>

// Main checks capture admission before observing and again before sending. FrameGate computes
// changed locally. Both time samples are milliseconds from the same monotonic clock.
export const LIVE_FRAME_GATE = Object.freeze({ width: 256, height: 160 } as const)
const monotonic = refine(finite, (n) => n >= 0)
const liveAccess = { ...scope, ...binding, capture: canCapture, consent: on }
const audioFacts = record(liveAccess)
const frameFacts = record({
  ...liveAccess,
  changed: on,
  nowMs: monotonic,
  lastSentMs: union(monotonic, none),
})
export type LiveAudioFacts = Infer<typeof audioFacts>
export type LiveFrameFacts = Infer<typeof frameFacts>

function sameStream(snapshot: LiveSnapshot, facts: LiveAudioFacts): boolean {
  return (
    snapshot.sessionId === facts.sessionId &&
    snapshot.generation === facts.generation &&
    snapshot.config?.provider === facts.provider &&
    snapshot.config.credentialSource === facts.credentialSource
  )
}
export function canSendLiveAudio(snapshot: unknown, facts: unknown): boolean {
  return (
    isLiveSnapshot(snapshot) &&
    snapshot.broadcast.micLive &&
    audioFacts(facts) &&
    sameStream(snapshot, facts)
  )
}
export function canSendLiveFrame(snapshot: unknown, facts: unknown): boolean {
  if (
    !isLiveSnapshot(snapshot) ||
    !snapshot.broadcast.screenLive ||
    !snapshot.config?.videoEnabled ||
    !frameFacts(facts) ||
    !sameStream(snapshot, facts)
  )
    return false
  if (facts.lastSentMs === null) return (snapshot.broadcast.framesSent ?? 0) === 0
  return facts.nowMs - facts.lastSentMs >= 1000 / snapshot.config.maxFps
}

export const isLiveCommand = union(
  refine(
    record(
      { ...scope, type: literal('startLive'), config: isLiveConfig },
      { voiceConnectionConsent: isVoiceConnectionConsent },
    ),
    (command) => isVoiceConnectionConfig(command.config) === !!command.voiceConnectionConsent,
  ),
  record({ ...scope, type: literal('stopLive', 'muteMic') }),
  record(
    { ...scope, type: literal('unmuteMic') },
    { voiceConnectionConsent: isVoiceConnectionConsent },
  ),
  record({ ...scope, type: literal('bargeIn'), cause: isLiveBargeInCause }),
  /** One step more for this session, over the cap the person was shown. */
  record({ ...scope, type: literal('raiseCap'), capMicroUsd: counter }),
)
export type LiveCommand = Infer<typeof isLiveCommand>

export const LIVE_ERRORS = Object.freeze([
  'gemini_live_missing_key',
  'gemini_live_invalid_key',
  'gemini_live_disconnected',
  'openai_realtime_missing_key',
  'openai_realtime_invalid_key',
  'openai_realtime_disconnected',
  'gemini_duplex_missing_key',
  'gemini_duplex_invalid_key',
  'gemini_duplex_disconnected',
  'openai_live_missing_key',
  'openai_live_invalid_key',
  'openai_live_disconnected',
  'live_mic_permission_denied',
  'live_mic_unavailable',
  'live_audio_failed',
  'live_screen_unavailable',
  'live_protected_app',
  'live_secure_input',
  'live_consent_revoked',
  'live_stale_generation',
  'live_policy_denied',
  'live_comm_error',
  'live_cost_cap',
  'live_usage_unavailable',
] as const)
export const isLiveError = literal(...LIVE_ERRORS)
export type LiveError = Infer<typeof isLiveError>

/** The error a start answers with when a pause stops it. The pause notice already says why. */
export const LIVE_PAUSE_ERRORS: Readonly<Partial<Record<LivePauseReason, LiveError>>> =
  Object.freeze({
    protected_app: 'live_protected_app',
    secure_input: 'live_secure_input',
    mic_permission: 'live_mic_permission_denied',
    mic_unavailable: 'live_mic_unavailable',
    audio_failed: 'live_audio_failed',
    consent_revoked: 'live_consent_revoked',
    screen_permission: 'live_screen_unavailable',
    cost_cap: 'live_cost_cap',
    usage_unavailable: 'live_usage_unavailable',
  })

export function isLiveErrorFor(config: unknown, error: unknown): error is LiveError {
  if (!isLiveConfig(config) || !isLiveError(error)) return false
  if (error.startsWith('live_')) return true
  return (
    error.startsWith(config.provider + '_') &&
    (config.credentialSource === 'byok' || error.endsWith('_disconnected'))
  )
}

export const isLiveCommandReply = union(
  record({ ok: on, snapshot: isLiveSnapshot }),
  record({ ok: off, error: isLiveError }),
)
export type LiveCommandReply = Infer<typeof isLiveCommandReply>

// A structurally valid reply can still belong to another stream. Start must echo the
// selected transport and media limits, including a budget supplied by default.
export function isLiveStartReplyFor(command: unknown, reply: unknown): reply is LiveCommandReply {
  if (!isLiveCommand(command) || command.type !== 'startLive' || !isLiveCommandReply(reply))
    return false
  if (!reply.ok) return isLiveErrorFor(command.config, reply.error)
  const { snapshot } = reply
  const actual = resolveLiveConfig(snapshot.config)
  const expected = resolveLiveConfig(command.config)
  return (
    actual !== null &&
    expected !== null &&
    snapshot.sessionId === command.sessionId &&
    snapshot.generation === command.generation &&
    actual.provider === expected.provider &&
    actual.credentialSource === expected.credentialSource &&
    actual.voiceEnabled === expected.voiceEnabled &&
    actual.videoEnabled === expected.videoEnabled &&
    actual.maxFps === expected.maxFps &&
    actual.bargeInBudgetMs === expected.bargeInBudgetMs
  )
}

// Separate channels keep the original IPC and closed session state machine intact.
export const SKYBERGA_LIVE_IPC = Object.freeze({
  getSnapshot: 'skyberga:v2:live:getSnapshot',
  prepareVoiceConnection: 'skyberga:v2:live:prepareVoiceConnection',
  command: 'skyberga:v2:live:command',
  snapshot: 'skyberga:v2:live:snapshot',
} as const)
export interface SkybergaLiveIpc {
  [SKYBERGA_LIVE_IPC.getSnapshot]: () => Promise<LiveSnapshot | null>
  [SKYBERGA_LIVE_IPC.prepareVoiceConnection]: (
    scope: VoiceConnectionScope,
  ) => Promise<VoiceConnectionOffer | null>
  [SKYBERGA_LIVE_IPC.command]: (command: LiveCommand) => Promise<LiveCommandReply>
  [SKYBERGA_LIVE_IPC.snapshot]: (snapshot: LiveSnapshot) => void
}
export interface SkybergaLiveBridge {
  getSnapshot: SkybergaLiveIpc[typeof SKYBERGA_LIVE_IPC.getSnapshot]
  prepareVoiceConnection?: SkybergaLiveIpc[typeof SKYBERGA_LIVE_IPC.prepareVoiceConnection]
  command: SkybergaLiveIpc[typeof SKYBERGA_LIVE_IPC.command]
  onSnapshot(listener: SkybergaLiveIpc[typeof SKYBERGA_LIVE_IPC.snapshot]): () => void
}
