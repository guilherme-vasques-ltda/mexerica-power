// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Desktop main-process hooks wiring HUD `clearInk` and Quick instant-command interception.
import { join } from 'node:path'

import { isOwnDesktop } from '../../../mexerica/own-desktop.ts'

import { createOcrAdapter } from './ocr-adapter.ts'
import { createQuickRunner } from './quick-runner.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { bank, isTerminal, matchesProtectedApp, normalize, systemApps } from './surface-policy.ts'

import type { PanelState, createDesktopSession } from './desktop-session.ts'
import type { PanelHostHooks } from './host-ipc.ts'
import type { QuickRunResult } from './quick-runner.ts'

/**
 * Builds main-process panel hooks for Quick mode. When `quick.enabled` or `quick.instant` is off
 * (default), `onQuickText` returns false immediately and HUD messages flow unchanged to the model.
 */
export function createQuickHostHooks(
  state: PanelState,
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
): PanelHostHooks {
  const ocr = createOcrAdapter({
    executable: join(core.root, 'skyberga-ocr'),
    surface: () => core.driver.surface(),
    excludedWindows: () => {
      const hud = state.hud?.captureExclusion()

      return hud ? [hud] : []
    },
    protectedApps: () => core.values().userApps.map(({ bundleId }) => bundleId),
  })

  const runner = createQuickRunner({
    flags: () => {
      const eff = effectiveQuickSettings(core.values())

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
    inspectSurface: () => {
      const sample = core.driver.surface()

      if (!sample) return { kind: 'unavailable' }
      if (
        sample.windowId === state.hud?.captureExclusion() ||
        isOwnDesktop(sample.appPid, sample.bundleId)
      ) {
        return { kind: 'own_hud' }
      }
      const userApps = core.values().userApps.map(({ bundleId }) => bundleId)

      if (
        matchesProtectedApp(systemApps, sample) ||
        matchesProtectedApp(userApps, sample) ||
        isTerminal(sample) ||
        bank.test(normalize(`${sample.appName} ${sample.windowTitle}`))
      ) {
        return { kind: 'protected' }
      }

      return { kind: 'allowed', surface: sample }
    },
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
      void core.overlay.clearInk('user')
    },
    scroll: async () => ({ ok: false, error: 'quick_unsupported' }),
    pressKeys: async () => ({ ok: false, error: 'quick_unsupported' }),
    findInPage: async () => ({ ok: false, error: 'quick_unsupported' }),
    resolveApp: async () => null,
    openApp: async () => ({ ok: false, error: 'quick_unsupported' }),
    openUrl: async (url, grant) => {
      if (core.runtime.checkCapture(grant).kind !== 'allowed') {
        return { ok: false, error: 'quick_protected_app' }
      }
      const { shell } = await import('electron')

      await shell.openExternal(url)

      return { ok: true }
    },
    readLabels: (surface, signal) => ocr(surface, signal, () => Boolean(core.controller.grant())),
    captureRegion: (surface, rect, signal) => {
      const grant = core.controller.grant()

      if (!grant) return Promise.resolve(null)

      return core.capture(surface, rect, signal, () => core.current(grant), true)
    },
    requestLabelApproval: async () => 'cancelled',
    clickLabel: async () => ({ ok: false, error: 'quick_unsupported' }),
  })

  return {
    onQuickText: async (text: string): Promise<boolean> => {
      const eff = effectiveQuickSettings(core.values())

      if (!eff.enabled || !eff.instant) return false
      const result: QuickRunResult = await runner.run(text)

      return result.handled
    },
  }
}
