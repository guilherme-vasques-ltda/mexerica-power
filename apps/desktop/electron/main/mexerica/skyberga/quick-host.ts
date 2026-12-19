// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Desktop main-process hooks wiring HUD `clearInk` and Quick instant-command interception.
import { createQuickApps } from './quick-app.ts'
import { createQuickRunner } from './quick-runner.ts'
import { sameSurface } from './safety-gate.ts'
import { effectiveQuickSettings } from './settings-wire.ts'

import type { CuaGateResult } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createDesktopSession } from './desktop-session.ts'
import type { PanelHostHooks } from './host-ipc.ts'
import type { QuickRunError } from './quick-runner-types.ts'
import type { Shell } from 'electron'

function refusal(kind: CuaGateResult['kind']): QuickRunError {
  if (kind === 'busy_human') return 'quick_paused'
  if (kind === 'comm_error') return 'quick_unsupported'

  return 'quick_protected_app'
}

/**
 * Builds main-process panel hooks for Quick mode. When `quick.enabled` or `quick.instant` is off,
 * `onQuickText` returns false immediately and HUD messages flow unchanged to the model.
 */
export function createQuickHostHooks(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  loadShell: () => Promise<Pick<Shell, 'openExternal'>> = () =>
    import('electron').then(({ shell }) => shell),
  apps: Pick<ReturnType<typeof createQuickApps>, 'resolve' | 'open'> = createQuickApps({
    protectedApps: () => core.values().userApps.map(({ bundleId }) => bundleId),
  }),
): PanelHostHooks {
  const quick = () => effectiveQuickSettings(core.values())
  let pendingUrl: AbortController | undefined
  const runner = createQuickRunner({
    supports: (kind) =>
      kind === 'clear' ||
      kind === 'control' ||
      kind === 'open_url' ||
      kind === 'invalid_url' ||
      kind === 'open_app',
    flags: () => {
      const eff = quick()

      return { quick: eff.enabled, instant: eff.instant, instantInShow: eff.instantInShow }
    },
    session: () => {
      const grant = core.controller.grant()
      const ctx = core.active()

      if (!grant || !ctx) return null
      const snap = core.controller.snapshot({
        userId: ctx.userId,
        deviceId: ctx.deviceId,
        conversationId: ctx.conversationId,
      })

      if (!snap || snap.state === 'stopped') return null

      return { grant, paused: snap.state === 'paused_human', screenLocked: false }
    },
    inspectSurface: () => ({ kind: 'unavailable' }),
    safetyCheck: (_intent, grant) => core.runtime.checkCapture(grant),
    clearInk: () => core.ink.clear('user'),
    pauseSession: () => {
      const grant = core.controller.grant()
      const ctx = core.active()

      if (!grant || !ctx) return
      void core.controller.command(
        { userId: ctx.userId, deviceId: ctx.deviceId, conversationId: ctx.conversationId },
        { type: 'pause', sessionId: grant.sessionId, generation: grant.generation },
      )
    },
    stopSession: () => core.stop(),
    cancelPending: () => {
      pendingUrl?.abort()
    },
    scroll: async () => ({ ok: false, error: 'quick_unsupported' }),
    pressKeys: async () => ({ ok: false, error: 'quick_unsupported' }),
    findInPage: async () => ({ ok: false, error: 'quick_unsupported' }),
    resolveApp: (name) => apps.resolve(name),
    openApp: async (app, grant, signal) => {
      const admitted = core.runtime.checkCapture(grant)

      if (admitted.kind !== 'allowed') return { ok: false, error: refusal(admitted.kind) }
      const flags = quick()

      if (
        signal.aborted ||
        grant.mode !== 'act' ||
        !core.current(grant) ||
        !flags.enabled ||
        !flags.instant
      )
        return { ok: false, error: 'quick_stale_target' }
      if (app.sensitive || app.ownApp) return { ok: false, error: 'quick_protected_app' }
      try {
        await apps.open(app)

        return { ok: true }
      } catch {
        return { ok: false, error: 'quick_unsupported' }
      }
    },
    openUrl: async (url, grant, signal) => {
      const before = core.runtime.checkCapture(grant)

      if (before.kind !== 'allowed') return { ok: false, error: 'quick_protected_app' }
      pendingUrl?.abort()
      const opening = new AbortController()

      pendingUrl = opening
      try {
        const shell = await loadShell()
        const flags = quick()

        if (
          opening.signal.aborted ||
          signal.aborted ||
          !core.current(grant) ||
          !flags.enabled ||
          !flags.instant
        )
          return { ok: false, error: 'quick_stale_target' }
        const after = core.runtime.checkCapture(grant)

        if (after.kind !== 'allowed' || !sameSurface(before.surface, after.surface))
          return { ok: false, error: 'quick_stale_target' }
        await shell.openExternal(url)

        return { ok: true }
      } catch {
        return { ok: false, error: 'quick_unsupported' }
      } finally {
        if (pendingUrl === opening) pendingUrl = undefined
      }
    },
    requestLabelApproval: async () => 'cancelled',
    clickLabel: async () => ({ ok: false, error: 'quick_unsupported' }),
  })

  return { onQuickText: (text) => runner.run(text) }
}
