// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Local runner for Skyberga Quick instant commands and macOS exact-label clicks.
// Enforces mode/flag policy (Option B: light navigation in Show me when instantInShow is on),
// SafetyGate checks, protected-app/HUD/lock boundaries, label approval at the fixed lock only and pixel revalidation.
/* eslint max-lines: ['error', { max: 410 }] */
import { frameChanged } from './capture-adapter.ts'
import { appOpenLocked, confirmReason } from './confirm-policy.ts'
import { instantScope, parseInstantCommand } from './instant.ts'
import { createLabelCache, matchExactLabel, validateOcrLabels } from './label-match.ts'
import { VOLUME_STEPS } from './mac-settings.ts'
import { knownSite } from './open-names.ts'
import { inBrowser, shortcutFor } from './quick-runner-types.ts'
import { sameSurface } from './safety-gate.ts'

import type { CuaGateResult, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { InstantIntent, ScrollDirection } from './instant.ts'
import type { OcrLabel } from './label-match.ts'
import type { QuickRunError, QuickRunnerDeps, QuickRunResult } from './quick-runner-types.ts'
import type { Surface } from './safety-gate.ts'

export type {
  QuickRunError,
  QuickRunnerDeps,
  QuickRunResult,
  QuickSurfaceState,
  QuickTelemetryEvent,
  ResolvedQuickApp,
} from './quick-runner-types.ts'

const sessionKey = (grant: SkybergaGrant) => `${grant.sessionId}:${grant.generation}`

/** What a refusal of the safety gate is called in Quick mode. */
export function refusal(kind: Exclude<CuaGateResult['kind'], 'allowed'>): QuickRunError {
  if (kind === 'busy_human') return 'quick_paused'

  return kind === 'policy_denied' ? 'quick_protected_app' : 'quick_unsupported'
}

export function createQuickRunner(deps: QuickRunnerDeps) {
  const platform = deps.platform ?? process.platform
  const clock = deps.now ?? (() => performance.now())
  const cache = createLabelCache()
  let lastScroll: {
    key: string
    direction: ScrollDirection
    unit: 'notches' | 'page'
    amount: number
  } | null = null

  const emit = (
    intent: InstantIntent['kind'],
    mode: SkybergaGrant['mode'] | 'none',
    start: number,
    ok: boolean,
    error?: QuickRunError,
  ) => {
    deps.telemetry?.({
      origin: 'instant',
      intent,
      mode,
      ok,
      ...(error ? { error } : {}),
      latencyMs: Math.max(0, Math.round((clock() - start) * 1000) / 1000),
    })
  }

  const fail = (
    intent: InstantIntent['kind'],
    mode: SkybergaGrant['mode'] | 'none',
    start: number,
    error: QuickRunError,
    preview?: string,
  ): QuickRunResult => {
    emit(intent, mode, start, false, error)

    return { handled: true, ok: false, intent, error, ...(preview ? { preview } : {}) }
  }

  const gateError = (res: CuaGateResult) => (res.kind === 'allowed' ? null : refusal(res.kind))

  async function runClickLabel(
    intent: Extract<InstantIntent, { kind: 'click_label' }>,
    grant: SkybergaGrant,
    surface: Surface,
    signal: AbortSignal,
    start: number,
  ): Promise<QuickRunResult> {
    if (platform !== 'darwin' || !deps.readLabels) {
      return fail(intent.kind, grant.mode, start, 'quick_unsupported')
    }
    const cached = cache.get({
      windowId: surface.windowId,
      appPid: surface.appPid,
      surfaceIdentity: surface.identity,
    })
    let labels: readonly OcrLabel[]

    if (cached) {
      labels = cached.labels
    } else {
      const read = await deps.readLabels(surface, signal)

      if (!read.ok) return fail(intent.kind, grant.mode, start, read.error)
      const valid = validateOcrLabels(read.labels, surface.windowId)

      if (!valid) return fail(intent.kind, grant.mode, start, 'quick_unsupported')
      cache.set({
        observationId: read.observationId,
        windowId: surface.windowId,
        appPid: surface.appPid,
        surfaceIdentity: surface.identity,
        labels: valid,
      })
      labels = valid
    }
    const matched = matchExactLabel(labels, intent.query, {
      quoted: intent.quoted,
      roleHint: intent.roleHint,
    })

    if (!matched.ok) return fail(intent.kind, grant.mode, start, matched.error)

    const beforePixels = deps.captureRegion
      ? await deps.captureRegion(surface, matched.label.rect, signal)
      : null
    const locked = confirmReason({
      role: matched.label.role,
      label: matched.label.text,
      appName: surface.appName,
      bundleId: surface.bundleId,
      windowTitle: surface.windowTitle,
    })
    const decision = locked
      ? await deps.requestLabelApproval({
          label: matched.label.text,
          rect: matched.label.rect,
          role: matched.label.role,
          surface,
          grant,
          signal,
        })
      : 'approved'

    if (decision !== 'approved' || signal.aborted) {
      cache.invalidate()

      return fail(intent.kind, grant.mode, start, 'quick_review_cancelled')
    }

    const current = deps.session()

    if (
      !current ||
      current.paused ||
      current.screenLocked ||
      sessionKey(current.grant) !== sessionKey(grant) ||
      current.grant.mode !== 'act'
    ) {
      cache.invalidate()

      return fail(
        intent.kind,
        grant.mode,
        start,
        current?.screenLocked ? 'computer_screen_locked' : 'quick_paused',
      )
    }
    const rechecked = await deps.inspectSurface()

    if (rechecked.kind !== 'allowed' || !sameSurface(surface, rechecked.surface)) {
      cache.invalidate()

      return fail(intent.kind, grant.mode, start, 'quick_stale_target')
    }
    const gateAfter = gateError(deps.safetyCheck(intent, current.grant, rechecked.surface))

    if (gateAfter) {
      cache.invalidate()

      return fail(intent.kind, grant.mode, start, gateAfter)
    }
    if (deps.captureRegion) {
      const afterPixels = await deps.captureRegion(rechecked.surface, matched.label.rect, signal)

      if (!beforePixels || !afterPixels || frameChanged(beforePixels, afterPixels)) {
        cache.invalidate()

        return fail(intent.kind, grant.mode, start, 'quick_stale_target')
      }
    }

    cache.invalidate()
    const clicked = await deps.clickLabel({
      label: matched.label,
      surface: rechecked.surface,
      grant: current.grant,
      signal,
    })

    if (!clicked.ok)
      return fail(intent.kind, grant.mode, start, clicked.error ?? 'quick_stale_target')
    emit(intent.kind, grant.mode, start, true)

    return { handled: true, ok: true, intent: intent.kind }
  }

  async function runOpenUrl(
    url: string,
    grant: SkybergaGrant,
    signal: AbortSignal,
    start: number,
  ): Promise<QuickRunResult> {
    if (signal.aborted) return fail('open_url', grant.mode, start, 'quick_paused')
    cache.invalidate()
    const opened = await deps.openUrl(url, grant, signal)

    if (!opened.ok)
      return fail('open_url', grant.mode, start, opened.error ?? 'quick_protected_app', url)
    emit('open_url', grant.mode, start, true)

    return { handled: true, ok: true, intent: 'open_url', preview: url }
  }

  return {
    invalidateCache() {
      cache.invalidate()
    },
    resetSession() {
      cache.invalidate()
      lastScroll = null
    },
    async run(
      text: string,
      signal: AbortSignal = new AbortController().signal,
    ): Promise<QuickRunResult> {
      const flags = deps.flags()

      if (!flags.quick) return { handled: false }
      const start = clock()
      const intent = parseInstantCommand(text)

      // Pausing and continuing by a written word work with instant commands off, as by voice.
      if (!intent || (!flags.instant && intent.kind !== 'control')) return { handled: false }
      if (deps.supports && !deps.supports(intent.kind)) return { handled: false }
      const current = deps.session()

      if (!current) return fail(intent.kind, 'none', start, 'quick_not_allowed')
      const { grant, paused, screenLocked } = current

      // With nothing paused, "continue" is an answer to whoever is in the conversation.
      if (intent.kind === 'control' && intent.action === 'resume' && !paused)
        return { handled: false }
      // Clear / pause / resume / stop / cancel always work in any mode, even over protected apps.
      if (intent.kind === 'clear' || intent.kind === 'control') {
        cache.invalidate()
        if (intent.kind === 'clear') await deps.clearInk()
        else if (intent.action === 'pause') await deps.pauseSession()
        else if (intent.action === 'resume') {
          if (!(await deps.resumeSession()))
            return fail(intent.kind, grant.mode, start, 'quick_paused')
        } else if (intent.action === 'stop') {
          lastScroll = null
          await deps.stopSession()
        } else await deps.cancelPending()
        emit(intent.kind, grant.mode, start, true)

        return { handled: true, ok: true, intent: intent.kind }
      }

      if (screenLocked) return fail(intent.kind, grant.mode, start, 'computer_screen_locked')
      if (paused) return fail(intent.kind, grant.mode, start, 'quick_paused')
      const scope = instantScope(intent)

      if (scope === 'navigation') {
        const okInMode = grant.mode === 'act' || (grant.mode === 'show' && flags.instantInShow)

        if (!okInMode) return fail(intent.kind, grant.mode, start, 'quick_not_allowed')
      } else if (grant.mode !== 'act') {
        return fail(intent.kind, grant.mode, start, 'quick_not_allowed')
      }

      if (intent.kind === 'invalid_url') {
        return fail(intent.kind, grant.mode, start, 'quick_url_invalid', intent.raw)
      }
      if (intent.kind === 'open_app') {
        const app = await deps.resolveApp(intent.app)

        if (!app) {
          const site = knownSite(intent.app)

          return site ? runOpenUrl(site, grant, signal, start) : { handled: false }
        }
        // Not sure which app the person means: the whole request goes to the model.
        if (app === 'ambiguous') return { handled: false }
        if (app.sensitive || app.ownApp || appOpenLocked(app))
          return fail(intent.kind, grant.mode, start, 'quick_protected_app')
        if (signal.aborted) return fail(intent.kind, grant.mode, start, 'quick_paused')
        cache.invalidate()
        const opened = await deps.openApp(app, grant, signal)

        if (!opened.ok)
          return fail(intent.kind, grant.mode, start, opened.error ?? 'quick_unsupported')
        emit(intent.kind, grant.mode, start, true)

        return { handled: true, ok: true, intent: intent.kind }
      }
      if (intent.kind === 'volume' || intent.kind === 'setting') {
        const step = intent.kind === 'volume' ? VOLUME_STEPS[intent.action] : intent.step
        const told = await deps.changeSetting?.(step, grant)

        if (!told?.ok)
          return fail(intent.kind, grant.mode, start, told?.error ?? 'quick_unsupported')
        emit(intent.kind, grant.mode, start, true)

        return {
          handled: true,
          ok: true,
          intent: intent.kind,
          ...(told.notice && { notice: told.notice }),
        }
      }
      if (intent.kind === 'open_url') return runOpenUrl(intent.url, grant, signal, start)
      if (intent.kind === 'history' && intent.action === 'undo') {
        const undone = await deps.undoSetting?.(grant)

        if (undone && !undone.ok)
          return fail(intent.kind, grant.mode, start, undone.error ?? 'quick_unsupported')
        if (undone) {
          emit(intent.kind, grant.mode, start, true)

          return { handled: true, ok: true, intent: intent.kind, notice: undone.notice }
        }
      }

      const inspected = await deps.inspectSurface()

      if (inspected.kind === 'locked')
        return fail(intent.kind, grant.mode, start, 'computer_screen_locked')
      if (inspected.kind === 'protected' || inspected.kind === 'own_hud')
        return fail(intent.kind, grant.mode, start, 'quick_protected_app')
      if (inspected.kind !== 'allowed')
        return fail(intent.kind, grant.mode, start, 'quick_target_missing')

      const gateErr = gateError(deps.safetyCheck(intent, grant, inspected.surface))

      if (gateErr) return fail(intent.kind, grant.mode, start, gateErr)
      if (signal.aborted) return fail(intent.kind, grant.mode, start, 'quick_paused')

      // Elsewhere the same keys may close a whole document: that is for the Bot to look at.
      if (intent.kind === 'tab' && intent.action === 'close' && !inBrowser(inspected.surface))
        return { handled: false }
      if (intent.kind === 'click_label') {
        return runClickLabel(intent, grant, inspected.surface, signal, start)
      }
      if (intent.kind === 'scroll') {
        const key = sessionKey(grant)
        const resolved = intent.repeat
          ? lastScroll && lastScroll.key === key
            ? lastScroll
            : null
          : { key, direction: intent.direction, unit: intent.unit, amount: intent.amount }

        if (!resolved) return fail(intent.kind, grant.mode, start, 'quick_unknown')
        cache.invalidate()
        const res = await deps.scroll({
          direction: resolved.direction,
          unit: resolved.unit,
          amount: resolved.amount,
          ...(intent.keep && { keep: true }),
          surface: inspected.surface,
          grant,
          signal,
        })

        if (!res.ok) return fail(intent.kind, grant.mode, start, res.error ?? 'quick_unsupported')
        lastScroll = resolved
        emit(intent.kind, grant.mode, start, true)

        return { handled: true, ok: true, intent: intent.kind }
      }
      if (intent.kind === 'find') {
        cache.invalidate()
        const res = await deps.findInPage({
          query: intent.query,
          surface: inspected.surface,
          grant,
          signal,
        })

        if (!res.ok) return fail(intent.kind, grant.mode, start, res.error ?? 'quick_unsupported')
        emit(intent.kind, grant.mode, start, true)

        return { handled: true, ok: true, intent: intent.kind }
      }

      cache.invalidate()
      const { error, ...res } = await deps.pressKeys({
        shortcut: shortcutFor(intent, platform),
        surface: inspected.surface,
        grant,
        signal,
      })

      if (!res.ok) return fail(intent.kind, grant.mode, start, error ?? 'quick_unsupported')
      emit(intent.kind, grant.mode, start, true)

      return { handled: true, intent: intent.kind, ...res, ok: true }
    },
  }
}
