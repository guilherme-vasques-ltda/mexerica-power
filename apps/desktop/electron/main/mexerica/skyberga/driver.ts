// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 379] -- One driver, with every way it reads and acts. */
import { appHasKeyboard } from './app-keyboard.ts'
import { downloadAsk } from './download-ask.ts'
import { fileMark } from './save-sheet.ts'
import { clipboard } from 'electron'
import { CuaHost } from '../../local-runtime/cua-host.ts'
import type { ServerConfig } from '../../local-runtime/cua-host.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SurfaceIdentity } from './safety-gate.ts'
import { sameSurface } from './surface-policy.ts'
import { sameWindow } from './window-view.ts'
import { otherWindows } from './other-windows.ts'
import { sameTab, tabOf } from './step-tab.ts'
import type { InputTarget } from './step-tab.ts'
import type { DraftCheck } from './step-draft.ts'
import type { MessageFrom } from './execution-adapter.ts'
import { windowSelector } from './driver-window.ts'
import { driverReading } from './driver-reading.ts'
import type { DriverRead } from './driver-reading.ts'
import { driverRecord } from './browser-attachment.ts'
import {
  focusReader,
  lookAtSurface,
  probeSurface,
  quickSurface,
  readSurface,
  sharedLook,
  stepWindow,
  watchSurface,
} from './surface-look.ts'
import { createBrowserHost } from './browser-host.ts'
import {
  checkNativeDraft,
  readNativeFields,
  readNativeMessage,
  readsFields,
  prepareNativeExecution,
  spareExecutor,
  verifyNativeAction,
} from './execution-adapter.ts'
import type { DriverResult } from './session-controller.ts'
import type { PointWindow } from './point-reply.ts'
import { overSelected } from './live-keys.ts'
import type { PutBackInput, WindowInput } from './live-keys.ts'
import type { Opening } from './surface-probe.ts'
import type { createActionRunner } from './action-runner.ts'
import { namedAsMac } from './windows-ax.ts'
import { atRest, cellCall, leavesSheet, pastesOut } from './engine-cell.ts'
import { engineAction, x11Ax } from './x11-driver.ts'

type Runner = Parameters<typeof createActionRunner>[0]

/** What was copied last, as plain text and as a page gives it. */
async function copied() {
  const items = await clipboard.read()
  const as = async (type: string) => {
    const parts = items
      .filter(({ types }) => types.includes(type))
      .map((item) => item.getType(type))

    return (
      await Promise.all((await Promise.all(parts)).map((part) => (part as Blob).text()))
    ).join('\n')
  }

  return { text: await as('text/plain'), html: await as('text/html') }
}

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

  const quick = process.platform === 'darwin' ? quickSurface(executable) : null
  const surface = sharedLook(executable, quick?.read)

  const focus = focusReader(executable)
  const read: DriverRead = async (tool, args, signal) => {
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
  const { metadata, snapshot, locate } = driverReading(executable, read, probe, surface)
  const prepare: Runner['prepare'] = async (...args) => {
    const [intent, call, signal, expiresAt, controlIdentity, draft, drop, held] = args

    if (
      intent.browser ||
      signal.aborted ||
      !current(intent.grant) ||
      !controlIdentity ||
      (intent.action === 'type_text' &&
        intent.args.replace &&
        (process.platform !== 'win32' ||
          intent.grant.mode !== 'act' ||
          !Object.values(controlIdentity).some(Boolean))) ||
      // A search box and the body of a note may have no name at all. The executor checks that it
      // still has none.
      (intent.action !== 'type_text' &&
        intent.target.semantic.role !== 'AXTextArea' &&
        !Object.values(controlIdentity).some(Boolean))
    )
      return null
    const { target } = intent
    const sample = await stepWindow(intent, probe, surface, signal)
    const expand = call.tool === 'expand'

    if (
      !sample ||
      !current(intent.grant) ||
      !sameWindow(sample, target) ||
      (expand && (process.platform !== 'darwin' || sample.bundleId !== 'com.apple.Safari'))
    )
      return null
    if (process.platform === 'linux')
      return draft || drop ? null : engineAction(host, call, signal, expiresAt)
    if (leavesSheet(intent, sample.bundleId)) return null
    if (await pastesOut({ names: [target.semantic.redactedLabel] }, sample.bundleId, copied))
      return null
    const cell = !expand && !draft && cellCall(intent, sample.bundleId, call.args)

    // What the person is writing in a cell stays as they left it.
    if (cell) return atRest(focus(sample)) ? engineAction(host, cell, signal, expiresAt) : null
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
        action: expand ? 'expand' : intent.action,
        ...intent.args,
      },
      expiresAt,
      signal,
    )

    if (!job) return null
    let result: DriverResult = 'unknown'
    const tab = tabOf(sample)
    const still = async () => {
      const now = tabOf(await probe.read(signal, target))

      return expand || sample.bundleId === 'msedge' ? tab === now : sameTab(tab, now)
    }

    return {
      child: job.child,
      eventTag: job.eventTag,
      tab,
      async write() {
        result = await job.send(held && tab ? still : undefined)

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

  const preparePutBack = (input: PutBackInput, target: PointWindow, signal: AbortSignal) =>
    prepareWindowRequest(overSelected(input), target, signal)

  function prepareQuickInput(input: WindowInput, target: InputTarget, signal: AbortSignal) {
    return prepareWindowRequest(input, target, signal)
  }

  /** One executor request for the exact front window the caller admitted. Pasting is for Act only. */
  async function prepareWindowRequest(
    input: (WindowInput | { action: 'paste'; text: string }) &
      Partial<Pick<PutBackInput, 'chosen'>>,
    target: InputTarget,
    signal: AbortSignal,
  ) {
    const active = grant()
    const sample = await probe.read(signal, target.behind && target)

    if (
      signal.aborted ||
      !active ||
      active.mode === 'show' ||
      ((input.action === 'paste' || input.action === 'click_seen' || input.chosen) &&
        active.mode !== 'act') ||
      !current(active) ||
      !sample ||
      !sameWindow(sample, target) ||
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
        appHasKeyboard,
        ...input,
      },
      // It looks at the window twice before it presses.
      performance.now() + (input.action === 'click_seen' ? 990 : 450),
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

  /** This window, for a helper to read a field of: the one in front or, in the background, its own. */
  async function inPlace(target: SurfaceIdentity, signal: AbortSignal, act: boolean) {
    const active = grant()

    if (!active || (act && active.mode !== 'act') || !current(active) || signal.aborted) return null
    const sample = await probe.read(signal, active.mode === 'background' ? target : undefined)

    return sample && sameSurface(sample, target) && current(active)
      ? {
          at: { pid: sample.appPid, startTime: sample.startTime, windowId: sample.windowId },
          behind: !sample.focused,
          tab: tabOf(sample),
          bundle: sample.bundleId,
        }
      : null
  }

  const checkDraft = async (
    target: SurfaceIdentity,
    draft: DraftCheck,
    keys: string | undefined,
    signal: AbortSignal,
  ) => {
    const there = await inPlace(target, signal, true)

    return !!there && checkNativeDraft(executorPath, there.at, draft, keys, signal)
  }
  const readMessage = async (target: SurfaceIdentity, from: MessageFrom, signal: AbortSignal) => {
    const windows = process.platform === 'win32'

    if (process.platform !== 'darwin' && !(windows && from.draft && from.tab)) return null
    const there = await inPlace(target, signal, windows)

    if (
      !there ||
      (windows && (there.behind || there.bundle !== 'msedge' || there.tab !== from.tab))
    )
      return null
    const text = await readNativeMessage(
      executorPath,
      { ...there.at, behind: there.behind },
      from,
      signal,
    )

    if (!windows || text === null) return text

    return (await inPlace(target, signal, true))?.tab === from.tab ? text : null
  }

  const readFields = async (
    target: SurfaceIdentity,
    drafts: readonly DraftCheck[],
    signal: AbortSignal,
  ) => {
    const there = process.platform === 'darwin' ? await inPlace(target, signal, false) : null

    return (
      there && readNativeFields(executorPath, { ...there.at, behind: there.behind }, drafts, signal)
    )
  }

  /** What the helper of the Mac says of the page in front, or null when it cannot tell it apart. */
  const pageOpened = async (opening: Opening, signal: AbortSignal) => {
    const seen = await probe.read(signal, undefined, opening)

    if (seen?.pages && seen.newPage === undefined) return null

    return { at: seen?.atAddress === true, isNew: seen?.newPage === true }
  }

  return {
    surface,
    /** The window of an open app, also when another app is in front. */
    windowOf: (bundleId: string, pages = false) => readSurface(executable, bundleId, pages),
    probe: probe.read,
    holdProbe: probe.hold,
    look: () => lookAtSurface(executable),
    glance: () => watch.read(),
    focus,
    copied,
    written: fileMark(executorPath),
    downloadAsk: downloadAsk(executorPath),
    reading: {
      checkDraft,
      readMessage,
      readFields,
      readsBack: readsFields(executorPath),
      ...(process.platform === 'darwin' && { pageOpened }),
    },
    snapshot,
    locate,
    metadata,
    ...(process.platform === 'darwin' && { windows: otherWindows(executable) }),
    prepare,
    preparePaste,
    preparePutBack,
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
      quick?.close()
      await Promise.allSettled([old?.close(), browser.interrupt()])
    },
  }
}
