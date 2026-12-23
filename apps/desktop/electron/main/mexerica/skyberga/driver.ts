// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync, spawn } from 'node:child_process'
import { screen } from 'electron'
import { CuaHost } from '../../local-runtime/cua-host.ts'
import type { ServerConfig } from '../../local-runtime/cua-host.ts'
import { BROWSER_APPS } from '../../../mexerica/own-desktop.ts'
import { isBounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { isSurfaceIdentity } from './safety-gate.ts'
import type { Surface, WindowAddress } from './safety-gate.ts'
import {
  createDriverWindowObserver,
  createDriverPointPinLocator,
  windowSelector,
} from './driver-window.ts'
import { driverRecord } from './browser-attachment.ts'
import { createSurfaceWatch } from './surface-watch.ts'
import { createBrowserHost } from './browser-host.ts'
import { prepareNativeExecution, verifyNativeAction } from './execution-adapter.ts'
import type { DriverResult } from './session-controller.ts'
import type { PointWindow } from './point-reply.ts'
import { readFocus } from './confirm-policy.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { LiveKeysInput } from './live-keys.ts'
import type { QuickInput } from './quick-input.ts'
import type { createActionRunner } from './action-runner.ts'

type Runner = Parameters<typeof createActionRunner>[0]
type Sample = Surface & { windowFrame: Electron.Rectangle; startTime: string }
/** Asks for the pages of a browser window too. */
const PAGES = ['--pages', BROWSER_APPS.map(({ source }) => source).join('|')]

/** What the helper said about a window, or null when it is not a whole answer. */
function sampleOf(value: Sample): Sample | null {
  if (
    !isSurfaceIdentity(value) ||
    !isBounds(value.windowFrame) ||
    !value.appName ||
    !value.bundleId ||
    typeof value.focused !== 'boolean' ||
    typeof value.windowTitle !== 'string' ||
    typeof value.startTime !== 'string'
  )
    return null

  return { ...value, category: 'ordinary' }
}

export function readSurface(
  executable: string,
  target?: WindowAddress,
  withPages = false,
): Sample | null {
  const window = target ? [String(target.appPid), String(target.windowId)] : []
  const pages = withPages ? PAGES : []

  try {
    const value = JSON.parse(
      execFileSync(executable, ['--surface', ...window, ...pages], {
        encoding: 'utf8',
        timeout: withPages ? 500 : 250,
        maxBuffer: 16384,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    ) as Sample

    return sampleOf(value)
  } catch {
    return null
  }
}

/** The window in front, watched by a helper of its own, for a look that must not wait. */
export function watchSurface(executable: string) {
  return createSurfaceWatch({
    launch: () =>
      spawn(executable, ['--watch-surface', ...PAGES], { stdio: ['ignore', 'pipe', 'ignore'] }),
    parse: (value) => sampleOf(value as Sample),
    look: () => readSurface(executable, undefined, true),
  })
}

export function desktopDriver(
  executable: string,
  config: ServerConfig,
  current: Runner['current'],
  grant: () => SkybergaGrant | null,
  executorPath: string,
) {
  let host: CuaHost | undefined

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
  const read: Parameters<typeof createDriverWindowObserver>[0] = async (tool, args, signal) => {
    const live = grant()

    if (!live || !current(live) || args.session !== live.sessionId) return null
    if (!host) {
      const instance = new CuaHost(live.sessionId, config, () => {
        if (host === instance) host = undefined
      })

      host = instance
    }

    return driverRecord(
      await host.run(
        { session: live.sessionId, turn: live.sessionId, tool, arguments: args },
        signal,
        async () => false,
        () => current(live),
      ),
    )
  }
  const metadata = (target: WindowAddress, background = false) => {
    const live = surface(background ? target : undefined)

    if (!live || live.windowId !== target.windowId || live.appPid !== target.appPid) return null
    const display = screen.getDisplayMatching(live.windowFrame)

    return {
      ...live,
      frontmost: true,
      surfaceIdentity: live.identity,
      displayId: String(display.id),
      scale: display.scaleFactor,
    }
  }
  const snapshot = createDriverWindowObserver(read, (intent) =>
    metadata(intent.target, intent.grant.mode === 'background'),
  )
  const locate = createDriverPointPinLocator(read, metadata, () => screen.getCursorScreenPoint())
  const prepare: Runner['prepare'] = async (intent, _call, signal, expiresAt, controlIdentity) => {
    if (
      intent.browser ||
      signal.aborted ||
      !current(intent.grant) ||
      !controlIdentity ||
      !Object.values(controlIdentity).some(Boolean)
    )
      return null
    const { target } = intent
    const sample = surface(intent.grant.mode === 'background' ? target : undefined)

    if (!sample || sample.appPid !== target.appPid || sample.windowId !== target.windowId)
      return null
    const job = await prepareNativeExecution(
      executorPath,
      {
        pid: sample.appPid,
        startTime: sample.startTime,
        windowId: sample.windowId,
        mode: intent.grant.mode,
        role: target.semantic.role,
        controlIdentity,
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

  function prepareQuickInput(
    input: QuickInput | LiveKeysInput,
    target: PointWindow,
    signal: AbortSignal,
  ) {
    return prepareWindowRequest(input, target, signal)
  }

  /** One executor request for the exact front window the caller admitted, in Act only. */
  function prepareWindowRequest(
    input: QuickInput | LiveKeysInput | { action: 'paste'; text: string },
    target: PointWindow,
    signal: AbortSignal,
  ) {
    const active = grant()
    const sample = surface()

    if (
      !active ||
      active.mode !== 'act' ||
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
    focus,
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
      await Promise.allSettled([old?.close(), browser.interrupt()])
    },
  }
}
