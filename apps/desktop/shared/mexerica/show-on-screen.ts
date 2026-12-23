// What the window, the main process and the "Show on screen" pages agree on (MEP-1553).
// Nothing here touches Electron, so it loads under plain `node --test`.
import { isValidShortcut } from '../../../../packages/personal-areas/src/global-dictation.ts'

export const DEFAULT_SHOW_ON_SCREEN_SHORTCUT = 'CommandOrControl+Alt+Shift+S'

export type ShowOnScreenSettings = { enabled: boolean; shortcut: string }

/** Reads saved settings; anything missing or malformed falls back to on with the default keys. */
export function parseShowOnScreenSettings(raw: unknown): ShowOnScreenSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>

  return {
    enabled: value.enabled !== false,
    shortcut:
      typeof value.shortcut === 'string' && isValidShortcut(value.shortcut)
        ? value.shortcut.trim()
        : DEFAULT_SHOW_ON_SCREEN_SHORTCUT,
  }
}

/** A framed area as fractions of the screen it was drawn on. */
export type Region = { x: number; y: number; width: number; height: number }

export type RegionFailure = 'cancelled' | 'permission' | 'protected' | 'unsupported' | 'failed'
export type RegionResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: RegionFailure }

export type ShowOnScreenNotice =
  | 'paused_for_meeting'
  | 'mic_busy'
  | 'mic_unavailable'
  | 'mic_missing'
  | 'no_team'
  | 'no_conversation'
  | 'team_changed'
  | 'voice_failed'
  | 'permission'
  | 'protected'
  | 'unsupported'
  | 'capture_failed'
  | 'sent'
  | 'handed'
  | 'saved_draft'

/** What the floating panel shows. The image travels only with the preview. */
export type PanelView =
  | { kind: 'listening'; startedAt: number | null; destination: string }
  | { kind: 'transcribing'; destination: string }
  | {
      kind: 'preview'
      image: Uint8Array
      text: string
      destination: string
      /** Grows each time the destination changes; Send answers with the one the person saw. */
      revision: number
      sending: boolean
      problem: 'send_failed' | 'destination_changed' | null
    }
  | { kind: 'notice'; notice: ShowOnScreenNotice }

export type PanelAction =
  | { kind: 'stop' }
  | { kind: 'cancel' }
  | { kind: 'allow' }
  | { kind: 'send'; text: string; revision: number }

export const MAX_QUESTION_CHARS = 20_000

const isFraction = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

export function isRegion(value: unknown): value is Region {
  const region = value as Region | null

  return (
    typeof region === 'object' &&
    region !== null &&
    [region.x, region.y, region.width, region.height].every(isFraction) &&
    region.width > 0 &&
    region.height > 0
  )
}

export function isPanelAction(value: unknown): value is PanelAction {
  const action = value as PanelAction | null

  if (typeof action !== 'object' || action === null) return false
  if (action.kind === 'send')
    return (
      typeof action.text === 'string' &&
      action.text.length <= MAX_QUESTION_CHARS &&
      Number.isSafeInteger(action.revision)
    )

  return action.kind === 'stop' || action.kind === 'cancel' || action.kind === 'allow'
}

export type ShowOnScreenWindowApi = {
  showOnScreenGetState?: () => Promise<ShowOnScreenSettings>
  showOnScreenConfigure?: (patch: Partial<ShowOnScreenSettings>) => Promise<{
    ok: boolean
    error?: string
    state: ShowOnScreenSettings
  }>
  showOnScreenSelect?(): Promise<RegionResult>
  showOnScreenCancelSelect?(): Promise<void>
  showOnScreenPanel?(view: PanelView | null): Promise<void>
  /** Writes the picture for the message being sent; `discard` removes one that did not go. */
  showOnScreenSave?(bytes: Uint8Array): Promise<string | null>
  showOnScreenDiscard?(path: string): Promise<void>
  showOnScreenRaise?(): Promise<void>
  /** Asks the system for screen recording, where it needs permission. */
  showOnScreenAllowScreen?(): Promise<void>
  onShowOnScreenTriggered?(listener: (press: { meeting: boolean }) => void): () => void
  onShowOnScreenAction?(listener: (action: PanelAction) => void): () => void
}

/** The bridge of the two pages this feature opens; it reaches nothing else of the app. */
export type ShowOnScreenPageApi = {
  frame(): Promise<Uint8Array | null>
  painted(): Promise<void>
  pick(region: Region | null): Promise<void>
  view(): Promise<PanelView | null>
  onView(listener: (view: PanelView) => void): () => void
  act(action: PanelAction): Promise<void>
  resize(height: number): Promise<void>
}
