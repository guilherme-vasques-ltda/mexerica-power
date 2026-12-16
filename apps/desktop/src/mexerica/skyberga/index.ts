// Skyberga in the renderer: the floating panel, the approval card, Point and Ask, and the
// settings section. Everything outside this folder goes through the two bridges in `bridge.ts`.
export { ApprovalCard, APPROVAL_FOCUS_GUARD_MS } from './ApprovalCard'
export { acceptSnapshot, scopeOf, testWithConsent } from './bridge.ts'
export { sky, skyLanguage, SKY_PT_BR } from './copy.ts'
export { releaseCropSrc, safeCropSrc } from './crop-src.ts'
export { useHudVoice, useNoDictation } from './dictation.ts'
export { evidenceOf, OBSERVED_COPY, VIA_COPY } from './evidence-view.ts'
export { hudView, refusedView } from './hud-view.ts'
export { guardLive, hasLiveBridge } from './live-bridge.ts'
export { liveChoiceOf, liveConfigOf, liveStatus } from './live-settings.ts'
export { createLiveTracker, isNewerLive } from './live-tracker.ts'
export {
  LIVE_CREDENTIAL_COPY,
  LIVE_ERROR_COPY,
  LIVE_PAUSE_COPY,
  LIVE_PROVIDER_COPY,
  liveErrorFor,
  liveView,
} from './live-view.ts'
export { LiveSettings } from './LiveSettings'
export { LiveEntry, LiveStrip } from './LiveStrip'
export { createMemoryLiveBridge } from './memory-live.ts'
export { HOLD_TO_TALK_MS } from './HudComposer'
export { createMemoryBridge } from './memory-bridge.ts'
export { MODE_COPY, modeQuestion, questionStands } from './mode.ts'
export {
  createMemorySettingsBridge,
  DEFAULT_SETTINGS,
  SAMPLE_MANDATORY_APPS,
} from './memory-settings.ts'
export { PointAndAskCard, SEND_FOCUS_GUARD_MS } from './PointAndAskCard'
export { PointingChip } from './PointingChip'
export { PointPins } from './PointPins'
export { PointReplyCard, REPLY_FEEDBACK_MS } from './PointReplyCard'
export { readSnapshot, resolveSkybergaPreloadApi } from './preload-adapter.ts'
export { ProtectedShield } from './ProtectedShield'
export { createSessionTracker } from './session-tracker.ts'
export {
  comboFromEvent,
  DEFAULT_SHORTCUTS,
  normalizeCombo,
  shortcutProblem,
  shortcutProblemText,
  shortcutText,
} from './shortcut-rules.ts'
export { ShortcutKeys, ShortcutRecorder } from './ShortcutRecorder'
export { SkybergaHud, SkybergaHudView, STOPPED_AUTO_CLOSE_MS } from './SkybergaHud'
export { SkybergaHudApp } from './SkybergaHudApp'
export { SkybergaSettings } from './SkybergaSettings'
export { SkybergaSettingsApp } from './SkybergaSettingsApp'
export { SkybergaUnavailable } from './SkybergaUnavailable'
export { useCropHandlePreview, useCropPreview } from './useCropPreview.ts'
export { useHudLive } from './useHudLive.ts'
export { useHudSession } from './useHudSession.ts'
export { useHudTheme } from './useHudTheme.ts'
export { usePointExtras } from './usePointExtras.ts'
export { useSkybergaLive } from './useSkybergaLive.ts'
export { useSkybergaSession } from './useSkybergaSession.ts'

export type { ApprovalCardProps } from './ApprovalCard'
export type { HudLiveSettings } from './hud-shell-hooks.ts'
export type {
  LiveCommand,
  LiveCommandReply,
  LiveConfig,
  LiveCredentialSource,
  LiveError,
  LivePauseReason,
  LiveProvider,
  LiveSnapshot,
  SkybergaLiveBridge,
  SkybergaLiveFeed,
} from './live-bridge.ts'
export type { LiveChoice, LiveKeySource, LiveStatus } from './live-settings.ts'
export type { LiveAction, LiveMedium, LivePhase, LiveView } from './live-view.ts'
export type { HudLive, LiveSetup } from './useHudLive.ts'
export type {
  CommandError,
  CommandReply,
  ConnectionTest,
  ExecutionMode,
  JevKeySource,
  JevSource,
  KeyPromptResult,
  ProtectedApp,
  SessionCommand,
  SessionMode,
  SessionSnapshot,
  SkybergaBridge,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
  SkybergaShortcuts,
} from './bridge.ts'
export type { SkyKey, SkyLanguage } from './copy.ts'
export type { HudEvidence } from './evidence-view.ts'
export type { SkybergaDictation, UseSkybergaDictation } from './dictation.ts'
export type { HudAction } from './hud-copy.ts'
export type { HudNotice, HudOptions, HudSummary, HudTone, HudView } from './hud-view.ts'
export type { HudVoice } from './HudComposer'
export type { HudJev, JevStatus } from './jev-view.ts'
export type { MemoryBridge } from './memory-bridge.ts'
export type { ModeQuestion, SkybergaMode } from './mode.ts'
export type { PointAndAskCardProps, PointAndAskMessage } from './PointAndAskCard'
export type { PinProblem, PointPinsProps } from './PointPins'
export type { PointReplyCardProps, PointReplyOutcome } from './PointReplyCard'
export type { SkybergaPreloadApi } from './preload-adapter.ts'
export type { Asked, SessionTracker } from './session-tracker.ts'
export type { ShortcutProblem, ShortcutVerdict } from './shortcut-rules.ts'
export type { SkybergaHudHandle, SkybergaHudProps, SkybergaHudViewProps } from './SkybergaHud'
export type { SkybergaHudAppProps } from './SkybergaHudApp'
export type { CropHandle } from './useCropPreview.ts'
export type { HudTheme } from './useHudTheme.ts'
export type { PointExtras } from './usePointExtras.ts'
