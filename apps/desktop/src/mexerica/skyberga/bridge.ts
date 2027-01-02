// Shared by the renderer, preload and main. Only key status and explicit opt-ins cross IPC.
import { isSessionSnapshot } from '../../../../../packages/skyberga/src/v1.4.ts'

import type { EngineStatus } from '../../../../../packages/skyberga/src/engine-status.ts'
import type {
  PlanningAiView,
  PlanningPreference,
} from '../../../../../packages/skyberga/src/planning-ai.ts'
import type {
  CommandReply,
  DecisionConfig,
  ExecutionMode,
  JevKeySource,
  JevKeyStatus,
  JevModel,
  OpenRouterDecisionModel,
  LiveConfig,
  LiveProvider,
  JevSource,
  OpenKeyPrompt,
  SessionCommand,
  SessionMode,
  SessionSnapshot,
  SkybergaBridge,
  SkybergaErrorCode,
  VoiceConnectionAvailability,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import type { SkybergaQuickPatch, SkybergaQuickSettings } from './quick-preferences.ts'

export type {
  CommandReply,
  ExecutionMode,
  JevKeySource,
  JevSource,
  SessionCommand,
  SessionMode,
  SessionSnapshot,
  SkybergaBridge,
  SkybergaQuickPatch,
  SkybergaQuickSettings,
}

/** What a refused command answers with: a contract error, or the 409 of a competing session. */
export type CommandError = SkybergaErrorCode | 'busy_session'

/**
 * The snapshot to keep after `next` arrives. Main owns the session, so a new session replaces
 * the current one; within a session an older generation or a revision that did not grow is
 * dropped, and so is anything that is not a valid snapshot.
 */
export function acceptSnapshot(
  current: SessionSnapshot | null,
  next: unknown,
): SessionSnapshot | null {
  if (!isSessionSnapshot(next)) return current
  if (current?.sessionId !== next.sessionId) return next
  if (next.generation < current.generation) return current
  if (next.generation === current.generation && next.revision <= current.revision) return current

  return next
}

export function canResumeSession(snapshot: unknown): boolean {
  return isSessionSnapshot(snapshot) && snapshot.state === 'paused_human' && snapshot.canResume
}

/** The session and generation a command must carry, taken from the snapshot it answers. */
export function scopeOf(snapshot: SessionSnapshot): { sessionId: string; generation: number } {
  return { sessionId: snapshot.sessionId, generation: snapshot.generation }
}

/** Where main may send the keyboard inside the panel. It names the place; the panel obeys. */
export type SkybergaFocusTarget = 'composer' | 'approval'

export const isFocusTarget = (value: unknown): value is SkybergaFocusTarget =>
  value === 'composer' || value === 'approval'

export type ProtectedApp = { bundleId: string; name: string }

/** The two shortcuts a person can change, as combos in the app's `ctrl+shift+space` form. */
export type SkybergaShortcuts = { pointAndAsk: string; focusHud: string }

export type SkybergaSettingsState = JevKeyStatus & {
  planningAi?: PlanningAiView
  liveConfig?: LiveConfig | null
  windowsLive?: boolean
  liveConsent?: boolean
  /** The most one Live session may spend, in cents; absent reads as the default cap. */
  liveCapCents?: number
  geminiLiveKeySaved?: boolean
  openaiRealtimeKeySaved?: boolean
  openaiLiveVoiceConnection?: VoiceConnectionAvailability
  enabled: boolean
  allowAct: boolean
  listenWhilePointing: boolean
  windowWatch?: boolean
  cornerBrowser?: boolean
  /** Only the Mac has the icon beside the clock. */
  menuBar?: boolean
  /** Whether the AI of a conversation may get a picture of the window. Absent where it cannot. */
  seesWindow?: boolean
  shortcuts: SkybergaShortcuts
  /** Shipped with Mexerica. Shown locked; nothing here removes one. */
  mandatoryApps: readonly ProtectedApp[]
  userApps: readonly ProtectedApp[]
  openrouterModel?: OpenRouterDecisionModel
  decision: DecisionConfig
  /**
   * The person asked to use the key Mexerica already holds for that source. It counts only
   * with consent given and that key still there, and no other key is tried in its place.
   */
  geminiReuseMexericaKey?: boolean
  openaiReuseMexericaKey?: boolean
  /** This month's Mexerica Cloud spend in cents, when main knows it. */
  cloudSpend: { spentCents: number; capCents: number; currency: string } | null
  /** Skyberga Quick feature flags (all default to off; absent from older saved settings). */
  quick?: SkybergaQuickSettings
}

export type SkybergaSettingsPatch = Partial<
  Pick<
    SkybergaSettingsState,
    | 'enabled'
    | 'allowAct'
    | 'listenWhilePointing'
    | 'windowWatch'
    | 'cornerBrowser'
    | 'menuBar'
    | 'seesWindow'
    | 'userApps'
    | 'openrouterModel'
    | 'geminiReuseMexericaKey'
    | 'openaiReuseMexericaKey'
    | 'liveCapCents'
  > & {
    shortcuts: Partial<SkybergaShortcuts>
    source: JevSource
    consent: boolean
    liveConfig: LiveConfig
    liveConsent: boolean
    liveConsentFor: LiveConfig
    planningPreference: PlanningPreference
    quick: SkybergaQuickPatch
  }
>

export type ConnectionTest =
  | { ok: true; latencyMs: number; model?: JevModel }
  | {
      ok: false
      reason:
        | 'gemini_invalid_key'
        | 'offline'
        | 'invalid_key'
        | 'missing_key'
        | 'budget_exhausted'
        | 'consent_required'
      /** The HTTP status, when the source answered with one. */
      status?: number
    }

/** How main's own key window ended, and the settings as they are after it. */
export type KeyPromptResult = Awaited<ReturnType<OpenKeyPrompt<SkybergaSettingsState>>>

/**
 * The settings side: main keeps the values, the Keychain keeps the keys. Nothing here takes or
 * returns a key: each is typed in a window main draws, outside this page.
 */
export type SkybergaSettingsBridge = {
  load: () => Promise<SkybergaSettingsState>
  update: (patch: SkybergaSettingsPatch) => Promise<SkybergaSettingsState>
  /** Opens the macOS app picker. Null when the person cancels. */
  pickApp: () => Promise<ProtectedApp | null>
  /**
   * Asks main to open its native window for a key and to put what is typed there straight into
   * the Keychain: the TypeSafe key when called with nothing or `'byok'`, and the key of
   * another source when called with its name (`'openrouter'`, `'gemini'`, `'openai'`). The
   * renderer never collects, holds or draws a key; it learns only whether one is saved. Saving
   * calls no source: testing is a separate step.
   */
  openKeyPrompt: OpenKeyPrompt<SkybergaSettingsState>
  openLiveKeyPrompt?: (provider: LiveProvider) => Promise<KeyPromptResult>
  onLiveChange?: (listener: () => void) => () => void
  /**
   * Calls the given source once. Testing one source never falls back to another, and no
   * source is called without the person's consent: main answers `consent_required` instead.
   */
  testConnection: (source: JevSource) => Promise<ConnectionTest>
  /** The engine in use on this computer, or why it cannot act there (MEP-1078). */
  engine?: () => Promise<EngineStatus | null>
}

/**
 * A connection test asked by the settings page. Without the person's consent it is answered
 * here and no call is made: main refuses as well, but nothing should leave to find that out.
 */
export function testWithConsent(
  bridge: Pick<SkybergaSettingsBridge, 'testConnection'>,
  settings: Pick<SkybergaSettingsState, 'decision'>,
  source: JevSource,
): Promise<ConnectionTest> {
  if (!settings.decision.consent) return Promise.resolve({ ok: false, reason: 'consent_required' })

  return bridge.testConnection(source)
}
