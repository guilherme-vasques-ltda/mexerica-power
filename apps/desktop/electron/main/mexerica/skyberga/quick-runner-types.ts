// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Shared types and platform shortcut mapping for Skyberga Quick instant runner.
import { isBrowserApp } from '../../../mexerica/own-desktop.ts'

import type {
  Bounds,
  CuaGateResult,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { QuickErrorCode } from '../../../../../../packages/skyberga/src/quick.ts'

import type { InstantIntent, ScrollDirection } from './instant.ts'
import type { OcrLabel } from './label-match.ts'
import type { Surface } from './safety-gate.ts'
import type { MacSettingStep } from './mac-settings.ts'

/**
 * `quick_find_term_not_written`: find opened, but Quick never types or pastes the query.
 * `quick_not_repeated`: "again" with nothing sure to repeat.
 * `quick_point_first`: "click this" with nothing to click under the mouse.
 * `quick_undo_…`: what came of putting back the text Skyberga had replaced.
 * `quick_setting_…`: a setting of the Mac could not be read back, macOS did not allow it or
 * waits for the person to, or the person changed it since.
 */
export type QuickRunError =
  | QuickErrorCode
  | 'computer_screen_locked'
  | 'quick_find_term_not_written'
  | 'quick_not_repeated'
  | 'quick_point_first'
  | 'quick_undo_none'
  | 'quick_undo_changed'
  | 'quick_undo_unsure'
  | 'quick_setting_unsure'
  | 'quick_setting_denied'
  | 'quick_setting_asks'
  | 'quick_setting_changed'

/** Said after a command that worked. */
export type QuickDone = 'quick_undone' | 'quick_setting_undone' | 'quick_setting_for_now'
export type QuickNotice = QuickRunError | QuickDone

export type QuickRunResult =
  | { handled: false }
  | {
      handled: true
      ok: true
      intent: InstantIntent['kind']
      preview?: string
      notice?: QuickDone
    }
  /** The words were found in the window and are being pointed at. */
  | { handled: true; ok: true; intent: 'point'; preview?: undefined; notice?: undefined }
  | {
      handled: true
      ok: false
      intent: InstantIntent['kind'] | 'point'
      error: QuickRunError
      preview?: string
    }

export type QuickTelemetryEvent = {
  origin: 'instant'
  intent: InstantIntent['kind']
  mode: SkybergaGrant['mode'] | 'none'
  ok: boolean
  error?: QuickRunError
  latencyMs: number
}

export type QuickSurfaceState =
  | { kind: 'allowed'; surface: Surface }
  | { kind: 'protected' | 'own_hud' | 'locked' | 'unavailable' }

export type ResolvedQuickApp = {
  name: string
  /** The name on the screen, when it is not the file name. */
  shown?: string
  /** The name the app says of itself, when it is neither of those. */
  declared?: string
  bundleName?: string
  bundleId: string
  sensitive: boolean
  ownApp: boolean
}

export type QuickRunnerDeps = {
  platform?: NodeJS.Platform
  supports?: (intent: InstantIntent['kind']) => boolean
  flags: () => { quick: boolean; instant: boolean; instantInShow: boolean }
  session: () => { grant: SkybergaGrant; paused: boolean; screenLocked: boolean } | null
  inspectSurface: () => QuickSurfaceState | Promise<QuickSurfaceState>
  safetyCheck: (intent: InstantIntent, grant: SkybergaGrant, surface: Surface) => CuaGateResult
  clearInk: () => Promise<{ cleared: number }> | { cleared: number }
  pauseSession: () => Promise<void> | void
  /** False while something still keeps it paused. */
  resumeSession: () => Promise<boolean>
  stopSession: () => Promise<void> | void
  cancelPending: () => Promise<void> | void
  /** Touches no window, so it needs none in front. Null when it changed. */
  changeSetting?: (
    step: MacSettingStep,
    grant: SkybergaGrant,
  ) => Promise<{ ok: boolean; error?: QuickRunError; notice?: QuickDone }>
  /** Null when the last thing Skyberga did was not a setting. */
  undoSetting?: (
    grant: SkybergaGrant,
  ) => Promise<{ ok: boolean; error?: QuickRunError; notice?: QuickDone } | null>
  scroll: (args: {
    direction: ScrollDirection
    unit: 'notches' | 'page'
    amount: number
    /** On until the person stops it. */
    keep?: true
    surface: Surface
    grant: SkybergaGrant
    signal: AbortSignal
  }) => Promise<{ ok: boolean; error?: QuickRunError }>
  pressKeys: (args: {
    shortcut: string
    surface: Surface
    grant: SkybergaGrant
    signal: AbortSignal
  }) => Promise<{ ok: boolean; error?: QuickRunError; notice?: QuickDone }>
  findInPage: (args: {
    query?: string
    surface: Surface
    grant: SkybergaGrant
    signal: AbortSignal
  }) => Promise<{ ok: boolean; error?: QuickRunError }>
  /** `ambiguous` when an installed app has the name, but which one to open is not certain. */
  resolveApp: (name: string) => Promise<ResolvedQuickApp | 'ambiguous' | null>
  openApp: (
    app: ResolvedQuickApp,
    grant: SkybergaGrant,
    signal: AbortSignal,
  ) => Promise<{ ok: boolean; error?: QuickRunError }>
  openUrl: (
    url: string,
    grant: SkybergaGrant,
    signal: AbortSignal,
  ) => Promise<{ ok: boolean; error?: QuickRunError }>
  readLabels?: (
    surface: Surface,
    signal: AbortSignal,
  ) => Promise<
    | { ok: true; observationId: string; labels: readonly OcrLabel[] }
    | { ok: false; error: QuickRunError }
  >
  captureRegion?: (
    surface: Surface,
    rect: Bounds,
    signal: AbortSignal,
  ) => Promise<Uint8Array | null>
  requestLabelApproval: (req: {
    label: string
    rect: Bounds
    role?: string
    surface: Surface
    grant: SkybergaGrant
    signal: AbortSignal
  }) => Promise<'approved' | 'cancelled' | 'expired'>
  clickLabel: (args: {
    label: OcrLabel
    surface: Surface
    grant: SkybergaGrant
    signal: AbortSignal
  }) => Promise<{ ok: boolean; error?: QuickRunError }>
  telemetry?: (event: QuickTelemetryEvent) => void
  now?: () => number
}

export const inBrowser = ({ bundleId, appName }: Surface) =>
  isBrowserApp({ bundleId, name: appName })

export function shortcutFor(
  intent: Extract<InstantIntent, { kind: 'tab' | 'zoom' | 'history' }>,
  platform: NodeJS.Platform,
): string {
  const mod = platform === 'darwin' ? 'cmd' : 'ctrl'

  if (intent.kind === 'tab') {
    if (intent.action === 'next') return 'ctrl+tab'
    if (intent.action === 'prev') return 'ctrl+shift+tab'
    if (intent.action === 'close') return `${mod}+w`

    return `${mod}+t`
  }
  if (intent.kind === 'zoom') {
    if (intent.action === 'in') return `${mod}+=`
    if (intent.action === 'out') return `${mod}+-`

    return `${mod}+0`
  }
  if (intent.action === 'back') return platform === 'darwin' ? 'cmd+[' : 'alt+left'
  if (intent.action === 'forward') return platform === 'darwin' ? 'cmd+]' : 'alt+right'
  if (intent.action === 'reload') return `${mod}+r`

  return `${mod}+z`
}
