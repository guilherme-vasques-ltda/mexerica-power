// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Live steps with no located control: keys and scrolling on the front window, opening or
// switching apps and opening a web address. They run right away; protected apps, secure input
// and Mexerica itself are refused, and a payment, password or Vault place is left to the person.
// Keys and scrolling classify the place, the supervised browser's page and the focused control
// before anything is sent; a place that cannot be classified is locked too.
import { isOwnApp } from '../../../mexerica/own-desktop.ts'

import { axLock, confirmReason } from './confirm-policy.ts'
import { createQuickApps } from './quick-app.ts'
import { validateInstantUrl } from './instant.ts'
import { isLiveShortcut } from './live-keys.ts'
import { sameSurface } from './safety-gate.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { CaptureAdmission, Surface } from './safety-gate.ts'
import type { createDesktopSession } from './desktop-session.ts'
import type { LiveKeysInput } from './live-keys.ts'
import type { PointWindow } from './point-reply.ts'
import type { QuickInput, QuickInputOutcome } from './quick-input.ts'
import type { ResolvedQuickApp } from './quick-runner-types.ts'
import type { CuaGateResult, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type LiveDirectStep =
  | { action: 'keys'; keys: string }
  | { action: 'window_scroll'; direction: 'up' | 'down'; amount: number }
  | { action: 'open_app'; app: string }
  | { action: 'switch_app'; app: string }
  | { action: 'open_url'; url: string }

export type LiveDirectResult =
  | 'done'
  | 'act_only'
  | 'locked'
  | 'protected_app'
  | 'person_busy'
  | 'target_changed'
  | 'not_found'
  | 'invalid_request'
  | 'live_paused'
  | 'failed'

type Deps = {
  platform: NodeJS.Platform
  current: (grant: SkybergaGrant) => boolean
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  /** The typed-text rules for one key: terminals and the line already typed in this window. */
  checkKey: (grant: SkybergaGrant, keys: string, target: PointWindow) => CuaGateResult
  surface: () => Surface | null
  /** The control that takes the next key in this window, raw and local; null when unreadable. */
  focus: (surface: Surface) => AxFacts | null
  /** When this window is the supervised browser's: its page, or null while unproven. */
  page: (surface: Surface) => { url: string | null } | null
  sendWindow: (
    grant: SkybergaGrant,
    input: QuickInput | LiveKeysInput,
    target: PointWindow,
    signal: AbortSignal,
  ) => Promise<QuickInputOutcome>
  apps: {
    resolve: (name: string) => Promise<ResolvedQuickApp | null>
    resolveBundle: (bundleId: string) => ResolvedQuickApp | null
    running: (app: ResolvedQuickApp) => Promise<boolean>
    open: (app: ResolvedQuickApp) => Promise<void>
  }
  openExternal: (url: string) => Promise<void>
}

const BUNDLE_LIKE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

function refusal(kind: Exclude<CaptureAdmission['kind'], 'allowed'>): LiveDirectResult {
  if (kind === 'busy_human') return 'person_busy'
  if (kind === 'comm_error') return 'live_paused'

  return 'protected_app'
}

export function createLiveDirect(deps: Deps) {
  const ready = (grant: SkybergaGrant, signal: AbortSignal) =>
    !signal.aborted && deps.current(grant) && grant.mode !== 'show'

  function lockedPlace(surface: Surface, bundleId: string) {
    const place = { appName: surface.appName, bundleId, windowTitle: surface.windowTitle }

    if (confirmReason(place)) return true
    const page = deps.page(surface)

    if (page && (!page.url || confirmReason({ url: page.url }))) return true
    const focus = deps.focus(surface)

    return !focus || Boolean(axLock(focus, place))
  }

  async function frontWindow(
    grant: SkybergaGrant,
    input: QuickInput | LiveKeysInput,
    signal: AbortSignal,
  ): Promise<LiveDirectResult> {
    if (grant.mode !== 'act') return 'act_only'
    const admitted = deps.checkCapture(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    const surface = deps.surface()

    if (!surface || !sameSurface(surface, admitted.surface)) return 'target_changed'
    if (isOwnApp({ pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }))
      return 'protected_app'
    if (lockedPlace(surface, admitted.surface.bundleId ?? surface.bundleId)) return 'locked'
    if (!ready(grant, signal)) return 'live_paused'
    const target = {
      appPid: surface.appPid,
      windowId: surface.windowId,
      surfaceIdentity: surface.identity,
    }

    if (input.action === 'live_keys') {
      const key = deps.checkKey(grant, input.keys, target)

      if (key.kind !== 'allowed') return refusal(key.kind)
    }
    const outcome = await deps.sendWindow(grant, input, target, signal)

    if (outcome === 'sent') return 'done'

    return outcome === 'refused' ? 'target_changed' : 'failed'
  }

  async function app(
    grant: SkybergaGrant,
    name: string,
    mustRun: boolean,
    signal: AbortSignal,
  ): Promise<LiveDirectResult> {
    if (deps.platform !== 'darwin') return 'failed'
    const admitted = deps.checkCapture(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    const wanted = name.trim()
    const resolved = BUNDLE_LIKE.test(wanted)
      ? deps.apps.resolveBundle(wanted)
      : await deps.apps.resolve(wanted)

    if (!resolved) return 'not_found'
    if (resolved.sensitive || resolved.ownApp) return 'protected_app'
    if (confirmReason({ appName: resolved.name, bundleId: resolved.bundleId })) return 'locked'
    if (mustRun && !(await deps.apps.running(resolved))) return 'not_found'
    if (!ready(grant, signal) || deps.checkCapture(grant).kind !== 'allowed') return 'live_paused'
    try {
      await deps.apps.open(resolved)

      return 'done'
    } catch {
      return mustRun ? 'not_found' : 'failed'
    }
  }

  async function url(grant: SkybergaGrant, raw: string, signal: AbortSignal) {
    const checked = validateInstantUrl(raw)

    if (!checked.ok) return 'invalid_request'
    const admitted = deps.checkCapture(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    if (confirmReason({ url: checked.url })) return 'locked'
    if (!ready(grant, signal)) return 'live_paused'
    try {
      await deps.openExternal(checked.url)

      return 'done'
    } catch {
      return 'failed'
    }
  }

  return async (
    step: LiveDirectStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
  ): Promise<LiveDirectResult> => {
    if (!ready(grant, signal)) return grant.mode === 'show' ? 'act_only' : 'live_paused'
    switch (step.action) {
      case 'keys':
        return isLiveShortcut(step.keys)
          ? frontWindow(grant, { action: 'live_keys', keys: step.keys }, signal)
          : 'invalid_request'
      case 'window_scroll':
        return frontWindow(grant, step, signal)
      case 'open_app':
        return app(grant, step.app, false, signal)
      case 'switch_app':
        return app(grant, step.app, true, signal)
      case 'open_url':
        return url(grant, step.url, signal)
    }
  }
}

/** The Live steps as the bridge's tool outcome. */
export function liveDirectTool(deps: Deps) {
  const direct = createLiveDirect(deps)

  return async (step: LiveDirectStep, grant: SkybergaGrant, signal: AbortSignal) => {
    const result = await direct(step, grant, signal)

    return result === 'done' ? toolDone : refused(result)
  }
}

/** The Live steps wired to this desktop's gate, executor, apps and browser opener. */
export function liveDirectFor(core: NonNullable<ReturnType<typeof createDesktopSession>>) {
  const { driver } = core

  return liveDirectTool({
    platform: process.platform,
    current: core.current,
    checkCapture: core.runtime.checkCapture,
    checkKey: core.runtime.checkKey,
    surface: () => driver.surface(),
    focus: (surface) => driver.focus(surface),
    page: (surface) =>
      driver.browser.runs(surface.appPid)
        ? { url: driver.browser.pageOf(surface.appPid, surface.windowId) }
        : null,
    sendWindow: core.runtime.quickInput,
    apps: createQuickApps({
      protectedApps: () => core.values().userApps.map(({ bundleId }) => bundleId),
    }),
    openExternal: async (url) => (await import('electron')).shell.openExternal(url),
  })
}
