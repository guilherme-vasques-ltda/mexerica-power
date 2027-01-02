// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 450] -- Every lock of a key or a scroll is read here, in order. */
// Live steps with no located control: keys and scrolling on the front window, opening or
// switching apps and opening a web address. They run right away; protected apps, secure input
// and Mexerica itself are refused, and a payment, password or Vault place is left to the person.
// Keys and scrolling classify the place, the supervised browser's page and the focused control
// before anything is sent; a place that cannot be classified is locked too.
import { isOwnApp } from '../../../mexerica/own-desktop.ts'

import { appOpenLocked, axLock, confirmReason } from './confirm-policy.ts'
import { pastesOut, spells } from './engine-cell.ts'
import type { Copied } from './engine-cell.ts'
import { createFileMoves } from './file-moves.ts'
import { createFileTexts } from './file-texts.ts'
import {
  fitsNameInput,
  isLiveShortcut,
  isWindowInput,
  keyOf,
  menuPath,
  movesCursor,
  movesFocus,
} from './live-keys.ts'
import { fitsMenu } from './menu-keys.ts'
import { inputEnds, previewLocked } from './preview-lock.ts'
import { sameSurface } from './safety-gate.ts'
import { pauseFor, savesWith, showsSaved, watchFor, windowTrace } from './step-evidence.ts'
import { desktopApps } from './windows-apps.ts'
import { liveOpenUrl, OPEN_WATCH } from './live-open-url.ts'
import { liveOtherWindow } from './live-other-window.ts'
import { prepareColdEdge, windowsOpened } from './windows-open.ts'
import { nativeHelper } from './windows.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { CaptureAdmission, Surface } from './safety-gate.ts'
import type { createDesktopSession } from './desktop-session.ts'
import type { MoveFileResult, MoveFileStep } from './file-moves.ts'
import type { FileFacts } from './file-texts.ts'
import type { MacSettings, MacSettingStep } from './mac-settings.ts'
import type { LiveDirectResult, LiveDirectStep } from './live-direct-step.ts'
import type { LiveKeysInput, WindowInput } from './live-keys.ts'
import type { otherWindows } from './other-windows.ts'
import type { PointWindow } from './point-reply.ts'
import type { QuickInputOutcome } from './quick-input.ts'
import type { ResolvedQuickApp } from './quick-runner-types.ts'
import type { CuaGateResult, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type { LiveDirectResult, LiveDirectStep }

type Core = NonNullable<ReturnType<typeof createDesktopSession>>
export type Deps = {
  platform: NodeJS.Platform
  current: (grant: SkybergaGrant) => boolean
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  /** Opening an app or a site, which needs no window in front. */
  checkOpen: (grant: SkybergaGrant) => CuaGateResult
  /** The typed-text rules for one key: terminals and the line already typed in this window. */
  checkKey: (grant: SkybergaGrant, keys: string, target: PointWindow) => CuaGateResult
  surface: () => Surface | null
  /** The control that takes the next key in this window, raw and local; null when unreadable. */
  focus: (surface: Surface) => AxFacts | null
  /** When this window is the supervised browser's: its page, or null while unproven. */
  page: (surface: Surface) => { url: string | null } | null
  /** A fingerprint of what the window shows now, or null when it cannot be read. */
  trace: (grant: SkybergaGrant, target: PointWindow, signal: AbortSignal) => Promise<string | null>
  /** Changes when the file open in this window is written. Null when there is none to look at. */
  written: (surface: Surface, signal: AbortSignal) => Promise<string | null>
  /** True after waiting for a person who was typing or clicking in the window. */
  waited: (signal: AbortSignal) => Promise<boolean>
  sendWindow: (
    grant: SkybergaGrant,
    input: WindowInput,
    target: import('./step-tab.ts').InputTarget,
    signal: AbortSignal,
  ) => Promise<QuickInputOutcome>
  apps: {
    resolve: (name: string) => Promise<ResolvedQuickApp | 'ambiguous' | null>
    resolveBundle: (bundleId: string) => Promise<ResolvedQuickApp | 'ambiguous' | null>
    running: (app: ResolvedQuickApp) => Promise<boolean>
    open: (app: ResolvedQuickApp) => Promise<void>
  }
  openExternal: (url: string) => Promise<void>
  /** The other windows of the app in front. Only where the helper knows how. */
  windows?: ReturnType<typeof otherWindows>
  /** What was copied last. */
  copied?: () => Promise<Copied>
  prepareColdPage?: (url: string, signal: AbortSignal) => ReturnType<typeof prepareColdEdge>
  coldPage?: (
    url: string,
    before: Surface | null,
    grant: SkybergaGrant,
    signal: AbortSignal,
  ) => Promise<boolean>
  moveFile: (step: MoveFileStep) => Promise<MoveFileResult>
  /** Left out where no file is read or written. */
  fileText?: ReturnType<typeof createFileTexts>
  /** Left out where there is no setting to change. */
  changeSetting?: (step: MacSettingStep, grant: SkybergaGrant) => ReturnType<MacSettings['change']>
  /** Whether sending, paying and deleting are left to the person here. */
  locked?: () => boolean
}

/** Whether this is still the window a key or a scroll was meant for. */
export type StillThere = ((surface: Surface) => Promise<boolean>) &
  import('./step-tab.ts').TabWatch & {
    /** Whether this key has to be asked about first, now that the cursor is known. */
    asks?: (surface: Surface, focus: AxFacts | null) => boolean
    /** Whether the address just opened is in front, also when no title changed with it. */
    came?: () => Promise<boolean>
    cold?: true
    /** The step is of a list, which ends where a page nobody knows comes to the front: `unseen`. */
    inList?: true
    unseen?: true
    /** What a step on a file found or read. */
    file?: FileFacts
  }

/** The reading before a key or a scroll never holds it for longer than this. */
const TRACE_MS = 400
/** The control that has the focus, by what it is and what it is called. */
const holderOf = ({ role, label, title, description }: AxFacts) =>
  [role, label, title, description].join('\n')
const FOLDER_PATHS = {
  Desktop: 'desktop',
  Documents: 'documents',
  Downloads: 'downloads',
} as const
const BUNDLE_LIKE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

function refusal(kind: Exclude<CaptureAdmission['kind'], 'allowed'>): LiveDirectResult {
  if (kind === 'busy_human') return 'person_busy'
  if (kind === 'comm_error') return 'live_paused'

  return 'protected_app'
}

export function createLiveDirect(deps: Deps) {
  const ready = (grant: SkybergaGrant, signal: AbortSignal) =>
    !signal.aborted && deps.current(grant) && grant.mode !== 'show'

  /** The control with the cursor, or null when this place is left to the person. */
  function openPlace(surface: Surface, bundleId: string, input: WindowInput) {
    const place = { appName: surface.appName, bundleId, windowTitle: surface.windowTitle }

    if (confirmReason(place)) return null
    const page = deps.page(surface)

    if (page && (!page.url || confirmReason({ url: page.url }))) return null
    const focus = deps.focus(surface)

    if (!focus || focus.role === 'AXMenuItem' || axLock(focus, place)) return null
    if (focus.menu !== undefined && !fitsMenu(input)) return null

    // A name field takes only what edits or commits a name; the rest stays locked there.
    return focus.nameField && !fitsNameInput(input) ? null : focus
  }

  async function frontWindow(
    grant: SkybergaGrant,
    input: WindowInput,
    signal: AbortSignal,
    there?: StillThere,
  ): Promise<LiveDirectResult> {
    // This key was chosen before the person was done, so the model looks again first.
    if (await deps.waited(signal)) return signal.aborted ? 'live_paused' : 'person_busy'
    const admitted = deps.checkCapture(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    const surface = deps.surface()

    if (!surface || !sameSurface(surface, admitted.surface)) return 'target_changed'
    if (isOwnApp({ pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }))
      return 'protected_app'
    const target = {
      appPid: surface.appPid,
      windowId: surface.windowId,
      surfaceIdentity: surface.identity,
      ...(there?.moved && { moved: there.moved }),
    }

    // Only the waiting ends: cutting a reading short stops the reader and pauses Live.
    const before = await Promise.race([
      deps.trace(grant, target, signal).catch(() => null),
      pauseFor(TRACE_MS, signal).then(() => null),
    ])

    const saving = input.action === 'live_keys' && savesWith(input.keys)
    const onDisk = saving ? await deps.written(surface, signal) : null

    if (there && !(await there(surface))) return 'target_changed'
    // A window that has just opened takes a moment to say where the cursor is, and no answer locks.
    await watchFor(() => deps.focus(surface), signal, { watchMs: 1500, pollMs: 100 })
    // The page and the focus may change during that reading, so every lock is read after it.
    if (!ready(grant, signal)) return 'live_paused'
    const again = deps.checkCapture(grant)

    if (again.kind !== 'allowed') return refusal(again.kind)
    const now = deps.surface()

    if (!now || !sameSurface(now, again.surface) || !sameSurface(now, surface))
      return 'target_changed'
    const focus = openPlace(now, again.surface.bundleId ?? now.bundleId, input)

    if (!focus) return 'locked'
    const chosen = input.action === 'menu' && input.marked

    // The item a key would have chosen is pressed only while it is the one marked.
    if (chosen && focus.menu !== input.menu) return 'target_changed'
    const bundleId = again.surface.bundleId ?? now.bundleId

    if (input.action === 'live_keys' && spells(input.keys, bundleId)) return 'locked'
    const pasted = {
      ...(input.action === 'live_keys' && { keys: input.keys }),
      ...(input.action === 'menu' && { names: menuPath(input.menu) }),
    }

    if (await pastesOut(pasted, bundleId, deps.copied)) return 'locked'
    if ((deps.locked ?? previewLocked)() && inputEnds(input, deps.focus(now), now.bundleId))
      return 'locked'
    if (input.action === 'live_keys' && there?.asks?.(now, deps.focus(now))) return 'target_changed'
    if (
      input.action === 'menu' &&
      confirmReason({ label: menuPath(input.menu), role: 'AXMenuItem' })
    )
      return 'locked'
    const keys = keyOf(input)

    if (keys) {
      const key = deps.checkKey(grant, keys, target)

      if (key.kind !== 'allowed') return refusal(key.kind)
    }
    const sameWindow = (front: Surface) =>
      front.appPid === now.appPid && front.windowId === now.windowId
    const cursor =
      input.action === 'live_keys' && !input.draft && movesCursor(input.keys) && focus.cursor
    const holder = input.action === 'live_keys' && movesFocus(input.keys) && holderOf(focus)
    const outcome = await deps.sendWindow(grant, input, target, signal)

    if (outcome === 'refused')
      return input.action === 'menu' && !chosen ? 'not_found' : 'target_changed'
    if (outcome === 'unknown') return 'failed'
    // The helper read the field back before it said so.
    if (input.action === 'name_text') return 'done'
    const seen = await watchFor(async () => {
      const front = deps.surface()

      if (!front) return null
      if (saving) {
        if (!sameWindow(front)) return null
        if (!onDisk) return showsSaved(now.windowTitle, front.windowTitle) ? true : null
        const file = await deps.written(front, signal)

        return file && file.split(':')[0] === onDisk.split(':')[0] && file !== onDisk ? true : null
      }
      if (!sameSurface(surface, front) || front.windowTitle !== surface.windowTitle) return true
      // The controls stay as they were when only the cursor, the selection or the focus moved.
      const at = (cursor || holder) && deps.focus(front)

      if (
        at &&
        ((cursor && at.cursor && at.cursor !== cursor) || (holder && holderOf(at) !== holder))
      )
        return true
      const after = before && (await deps.trace(grant, target, signal).catch(() => null))

      return after && after !== before ? true : null
    }, signal)

    return seen ? 'done' : 'unconfirmed'
  }

  async function app(
    grant: SkybergaGrant,
    name: string,
    mustRun: boolean,
    signal: AbortSignal,
  ): Promise<LiveDirectResult> {
    const { platform } = deps

    if (platform !== 'darwin' && platform !== 'win32') return 'failed'
    const admitted = deps.checkOpen(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    const wanted = name.trim()
    const resolved = BUNDLE_LIKE.test(wanted)
      ? await deps.apps.resolveBundle(wanted)
      : await deps.apps.resolve(wanted)

    if (resolved === 'ambiguous') return 'app_unsure'
    if (!resolved) return 'not_found'
    if (resolved.sensitive || resolved.ownApp) return 'protected_app'
    if (appOpenLocked(resolved)) return 'locked'
    if (mustRun && !(await deps.apps.running(resolved))) return 'not_found'
    if (!ready(grant, signal) || deps.checkOpen(grant).kind !== 'allowed') return 'live_paused'
    try {
      await deps.apps.open(resolved)
      const front = await watchFor(
        () => {
          const front = deps.surface()
          // The Start menu does not say which file a Store app runs.
          const named = platform === 'win32' && front?.appName === resolved.name

          return front && (named || front.bundleId === resolved.bundleId) ? true : null
        },
        signal,
        OPEN_WATCH,
      )

      return front ? 'done' : 'unconfirmed'
    } catch {
      return mustRun ? 'not_found' : 'failed'
    }
  }

  const url = liveOpenUrl(deps, ready, refusal)
  const otherWindow = liveOtherWindow(deps, ready, refusal)

  return async (
    step: LiveDirectStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    there?: StillThere,
  ): Promise<LiveDirectResult> => {
    if (!ready(grant, signal)) return grant.mode === 'show' ? 'act_only' : 'live_paused'
    switch (step.action) {
      case 'keys': {
        if (!isLiveShortcut(step.keys)) return 'invalid_request'
        const input: LiveKeysInput = { action: 'live_keys', keys: step.keys }

        if (step.draft) input.draft = step.draft

        return frontWindow(grant, input, signal, there)
      }
      case 'menu':
        if (!isWindowInput(step)) return 'invalid_request'

        return frontWindow(grant, step, signal, there)
      case 'name_text':
        return frontWindow(grant, step, signal, there)
      case 'window_scroll':
        return frontWindow(grant, step, signal, there)
      case 'open_app':
        return app(grant, step.app, false, signal)
      case 'switch_app':
        return app(grant, step.app, true, signal)
      case 'switch_window':
        return otherWindow(grant, step.window, signal, there)
      case 'open_url':
        return url(grant, step.url, signal, there)
      case 'see_window':
      case 'click_seen':
        return 'invalid_request'
      case 'move_file': {
        const admitted = deps.checkOpen(grant)

        return admitted.kind === 'allowed' ? deps.moveFile(step) : refusal(admitted.kind)
      }
      case 'find_files':
      case 'read_file':
      case 'write_file': {
        const admitted = deps.checkOpen(grant)

        if (admitted.kind !== 'allowed') return refusal(admitted.kind)
        if (!deps.fileText) return 'invalid_request'
        const { result, facts } = await deps.fileText(step, signal)

        // The person may have stopped it while the disk was read.
        if (!ready(grant, signal)) return result === 'done' ? 'unconfirmed' : 'live_paused'
        if (there && facts) there.file = facts

        return result
      }
      case 'mac_setting': {
        const admitted = deps.checkOpen(grant)

        if (admitted.kind !== 'allowed') return refusal(admitted.kind)

        const result = (await deps.changeSetting?.(step, grant)) ?? 'not_found'

        return result === 'done_for_now' ? 'done' : result
      }
    }
  }
}

/** The Live steps as the bridge's tool outcome. */
export function liveDirectTool(deps: Deps) {
  const direct = createLiveDirect(deps)

  return async (
    step: LiveDirectStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    there?: StillThere,
  ) => {
    const result = await direct(step, grant, signal, there)

    return result === 'done' ? toolDone : refused(result)
  }
}

async function personFolders() {
  const { app } = await import('electron')

  return (name: keyof typeof FOLDER_PATHS) => app.getPath(FOLDER_PATHS[name])
}

/** The Live steps wired to this desktop's gate, executor, apps and browser opener. */
export const liveDirectFor = (core: Core) => liveDirectTool(liveDirectDeps(core))

export function liveDirectDeps(core: Core): Deps {
  const { driver } = core

  return {
    platform: process.platform,
    current: core.current,
    checkCapture: (grant) => core.runtime.checkCapture(grant),
    checkOpen: core.runtime.checkOpen,
    checkKey: core.runtime.checkKey,
    surface: () => driver.surface(),
    focus: (surface) => driver.focus(surface),
    page: (surface) =>
      driver.browser.runs(surface.appPid)
        ? { url: driver.browser.pageOf(surface.appPid, surface.windowId) }
        : null,
    trace: async (grant, target, signal) => {
      const state = await driver.snapshot({ grant, target }, signal)

      return state && windowTrace(state)
    },
    written: (surface, signal) => driver.written(surface, signal),
    waited: (signal) => core.controller.sharedInput.waited(signal),
    sendWindow: core.runtime.quickInput,
    apps: desktopApps(core.root, () => core.values().userApps.map(({ bundleId }) => bundleId)),
    openExternal: async (url) => (await import('electron')).shell.openExternal(url),
    windows: driver.windows,
    copied: driver.copied,
    ...(process.platform === 'win32' && {
      prepareColdPage: (url, signal) =>
        prepareColdEdge(nativeHelper(core.root, 'executor'), url, signal),
      coldPage: (url, before, grant, signal) =>
        windowsOpened(url, before, signal, driver.probe, () => core.runtime.checkCapture(grant)),
    }),
    changeSetting: (step, grant) => core.settings.change(step, core.controller.signalFor(grant)),
    moveFile: async (step) => createFileMoves(await personFolders())(step),
    fileText: async (...args) => createFileTexts(await personFolders())(...args),
  }
}
