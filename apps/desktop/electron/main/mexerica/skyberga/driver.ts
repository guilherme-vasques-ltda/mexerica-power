// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile, execFileSync } from 'node:child_process'
import { screen } from 'electron'
import { CuaHost } from '../../local-runtime/cua-host.ts'
import type { ServerConfig } from '../../local-runtime/cua-host.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SurfaceIdentity, WindowAddress } from './safety-gate.ts'
import { sameSurface } from './surface-policy.ts'
import type { DraftCheck } from './step-draft.ts'
import {
  createDriverWindowObserver,
  createDriverPointPinLocator,
  windowSelector,
} from './driver-window.ts'
import { driverRecord } from './browser-attachment.ts'
import { lookAtSurface, probeSurface, readSurface, watchSurface } from './surface-look.ts'
import type { Sample } from './surface-look.ts'
import { createBrowserHost } from './browser-host.ts'
import {
  checkNativeDraft,
  prepareNativeExecution,
  spareExecutor,
  verifyNativeAction,
} from './execution-adapter.ts'
import type { DriverResult } from './session-controller.ts'
import type { PointWindow } from './point-reply.ts'
import { readFocus } from './confirm-policy.ts'
import { ordinaryOrigin } from './browser-page.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { WindowInput } from './live-keys.ts'
import type { createActionRunner } from './action-runner.ts'
import { toElectron } from './windows-places.ts'
import { namedAsMac } from './windows-ax.ts'
import { x11Action, x11Ax } from './x11-driver.ts'

type Runner = Parameters<typeof createActionRunner>[0]

export function desktopDriver(
  executable: string,
  config: ServerConfig,
  current: Runner['current'],
  grant: () => SkybergaGrant | null,
  executorPath: string,
) {
  let host: CuaHost | undefined
  const watch = watchSurface(executable)
  const probe = probeSurface(executable)

  const surface = (target?: WindowAddress): Sample | null => readSurface(executable, target, true)

  /** The control that takes the next key in this front window, decoded for the fixed lock. */
  function focus(target: WindowAddress): AxFacts | null {
    try {
      return readFocus(
        execFileSync(executable, ['--focus', String(target.appPid), String(target.windowId)], {
          encoding: 'utf8',
          timeout: 250,
          maxBuffer: 16384,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      )
    } catch {
      return null
    }
  }
  /** A mark of the file open in this front window, that changes when it is written. */
  const written = (target: WindowAddress, signal: AbortSignal) =>
    new Promise<string | null>((resolve) => {
      execFile(
        executorPath,
        ['--written', String(target.appPid), String(target.windowId)],
        { encoding: 'utf8', timeout: 500, maxBuffer: 256, signal },
        (error, out) =>
          resolve(!error && /^[\da-f]{64}:[\da-f]{64}$/.test(out.trim()) ? out.trim() : null),
      )
    })
  const read: Parameters<typeof createDriverWindowObserver>[0] = async (tool, args, signal) => {
    const live = grant()

    if (!live || !current(live) || args.session !== live.sessionId) return null
    if (!host) {
      const instance = new CuaHost(live.sessionId, config, () => {
        if (host === instance) host = undefined
      })

      host = instance
    }

    const reply = await host.run(
      { session: live.sessionId, turn: live.sessionId, tool, arguments: args },
      signal,
      async () => false,
      () => current(live),
    )

    return process.platform === 'linux'
      ? x11Ax(driverRecord(reply))
      : namedAsMac(driverRecord(reply))
  }
  const describe = (target: WindowAddress, live: Sample | null) => {
    if (!live || live.windowId !== target.windowId || live.appPid !== target.appPid) return null
    const display = screen.getDisplayMatching(toElectron(live.windowFrame))

    return {
      ...live,
      site: ordinaryOrigin(live.pages),
      frontmost: true,
      surfaceIdentity: live.identity,
      displayId: String(display.id),
      scale: display.scaleFactor,
    }
  }
  const metadata = (target: WindowAddress, background = false) =>
    describe(target, surface(background ? target : undefined))
  const snapshot = createDriverWindowObserver(read, async (intent, signal) =>
    intent.grant.mode === 'act'
      ? describe(intent.target, await probe.read(signal))
      : metadata(intent.target, intent.grant.mode === 'background'),
  )
  const locate = createDriverPointPinLocator(read, metadata, () => screen.getCursorScreenPoint())
  const prepare: Runner['prepare'] = async (...args) => {
    const [intent, call, signal, expiresAt, controlIdentity, draft, drop] = args

    if (
      intent.browser ||
      signal.aborted ||
      !current(intent.grant) ||
      !controlIdentity ||
      // A search box may have no name at all. The executor checks that it still has none.
      (intent.action !== 'type_text' && !Object.values(controlIdentity).some(Boolean))
    )
      return null
    const { target } = intent
    const sample =
      intent.grant.mode === 'act'
        ? await probe.read(signal)
        : surface(intent.grant.mode === 'background' ? target : undefined)

    if (
      !sample ||
      !current(intent.grant) ||
      sample.appPid !== target.appPid ||
      sample.windowId !== target.windowId
    )
      return null
    if (process.platform === 'linux')
      return draft || drop ? null : x11Action(host, call, signal, expiresAt)
    const job = await prepareNativeExecution(
      executorPath,
      {
        pid: sample.appPid,
        startTime: sample.startTime,
        windowId: sample.windowId,
        mode: intent.grant.mode,
        role: target.semantic.role,
        controlIdentity,
        ...(draft && { draft }),
        ...(drop && { drop }),
        bounds: target.bounds,
        action: intent.action,
        ...intent.args,
      },
      expiresAt,
      signal,
    )

    if (!job) return null
    let result: DriverResult = 'unknown'

    return {
      child: job.child,
      eventTag: job.eventTag,
      async write() {
        result = await job.send()

        return result
      },
      verify: async () => {
        if (typeof result === 'object') return verifyNativeAction(intent.action, result)

        return result === 'verified' ? 'unknown' : result
      },
      discard: job.discard,
    }
  }

  function preparePaste(text: string, target: PointWindow, signal: AbortSignal) {
    return prepareWindowRequest({ action: 'paste', text }, target, signal)
  }

  function prepareQuickInput(input: WindowInput, target: PointWindow, signal: AbortSignal) {
    return prepareWindowRequest(input, target, signal)
  }

  /** One executor request for the exact front window the caller admitted. Pasting is for Act only. */
  function prepareWindowRequest(
    input: WindowInput | { action: 'paste'; text: string },
    target: PointWindow,
    signal: AbortSignal,
  ) {
    const active = grant()
    const sample = surface()

    if (
      !active ||
      active.mode === 'show' ||
      (input.action === 'paste' && active.mode !== 'act') ||
      !current(active) ||
      !sample ||
      sample.appPid !== target.appPid ||
      sample.windowId !== target.windowId ||
      sample.identity !== target.surfaceIdentity
    )
      return null

    return prepareNativeExecution(
      executorPath,
      {
        pid: sample.appPid,
        startTime: sample.startTime,
        windowId: sample.windowId,
        mode: active.mode,
        role: input.action === 'paste' ? 'AXTextField' : 'AXWindow',
        bounds: sample.windowFrame,
        ...input,
      },
      performance.now() + 450,
      signal,
    )
  }
  const isolated = createBrowserHost({
    current,
    surface,
    launch: (root) =>
      new CuaHost(
        'skyberga-browser',
        { ...config, env: { ...config.env, CUA_DRIVER_BROWSER_PROFILE_ROOT: root } },
        () => {},
      ),
  })
  const { browser, refresh: refreshBrowser } = isolated

  return {
    surface,
    probe: probe.read,
    look: () => lookAtSurface(executable),
    glance: () => watch.read(),
    focus,
    written,
    checkDraft: async (
      target: SurfaceIdentity,
      draft: DraftCheck,
      keys: string | undefined,
      signal: AbortSignal,
    ) => {
      const active = grant()

      if (!active || active.mode !== 'act' || !current(active) || signal.aborted) return false
      const sample = await probe.read(signal)

      if (!sample || !sameSurface(sample, target) || !current(active)) return false

      return checkNativeDraft(
        executorPath,
        { pid: sample.appPid, startTime: sample.startTime, windowId: sample.windowId },
        draft,
        keys,
        signal,
      )
    },
    snapshot,
    locate,
    metadata,
    prepare,
    preparePaste,
    prepareQuickInput,
    browser,
    prepareBrowserAction: isolated.prepare,
    prepareBrowser: async (request: SkybergaGrant, origin: string, signal: AbortSignal) => {
      const bound = await isolated.prepareBrowser(request, origin, signal)

      if (!bound || signal.aborted || !current(request)) return null
      const info = metadata({ appPid: bound.pid, windowId: bound.windowId })

      if (!info || info.bundleId !== 'com.google.Chrome') return null

      return { ...bound, target: windowSelector(info, 'browser-window') }
    },
    refreshBrowser,
    async close() {
      const old = host

      host = undefined
      spareExecutor.drop()
      probe.close()
      await Promise.allSettled([old?.close(), browser.interrupt()])
    },
  }
}
