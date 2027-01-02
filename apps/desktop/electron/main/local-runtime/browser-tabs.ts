// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the idle reaper and tracker block add their wiring */
import path from 'node:path'

import { app, ipcMain, webContents } from 'electron'

import { attachAgentAdblock, prepareAgentWebviewAdblock } from '../../mexerica/browser-adblock.ts'
import { markBotBrowserAudio } from '../../mexerica/browser-audio.ts'
import {
  ancestorsOf,
  createBrowserIdleReaper,
  descendantsOf,
  isTrackedTabAwaited,
  isTrackedTabOnScreen,
  stopOnWillQuit,
} from '../../mexerica/browser-idle-reaper.ts'
import { owns as isRecordingTab } from '../../mexerica/vault-totp/recording-owners.ts'
import { raiseWindow } from '../../window-raise.ts'
import { partitionOf } from '../../mexerica/browser-profiles/catalog.ts'
import { agentProfile } from '../../mexerica/browser-profiles/bridge.ts'
import { setupLive, site } from '../../mexerica/browser-profiles/live.ts'
import type { ControlledTab as Tab } from '../../mexerica/browser-profiles/live.ts'
import { captureHeld } from '../../mexerica/vault-totp/capture-guard.ts'
import { runStructured } from '../../mexerica/browser-actions/index.ts'
import { t } from '../i18n.ts'
import { createWindow, focusedAppWindow } from '../windows.ts'

import { saveDownloadsOf, withDownloadNews } from './agent-downloads.ts'
import { handBack } from './browser-hand-back.ts'
import { describe, loaded, LOAD_TIMEOUT_MS, onPage, onWhite, unthrottled } from './browser-page.ts'
import { discardRecording, startRecording, stopRecording } from './browser-recording.ts'
import { openVideoWindow } from './browser-video-window.ts'
import { failed } from './cua-host.ts'
import { ask, closeDockTab, dockMirrorOf, focusDockTab, openDockTab } from './dock-mirror.ts'
import { proxyFetch } from './dock-proxy.ts'
import { showDownloadNotice } from './download-notice.ts'

import type { IdleCloseLease } from '../../mexerica/browser-idle-reaper.ts'
import type { BrowserCall } from './browser-stream.ts'
import type { CuaToolResult } from './cua-host.ts'
import type { CloseDockTabOptions } from './dock-mirror.ts'
import type { BrowserWindow, WebContents } from 'electron'

/** How long a window's workspace may take to come up and take a new tab. */
const HOST_TIMEOUT_MS = 30_000
/** How long the renderer may take to open a tab and attach its page. */
const ATTACH_TIMEOUT_MS = 20_000

const isHttp = (url: string | undefined): url is string => {
  if (!url || !/^https?:\/\//i.test(url)) return false
  const parsed = URL.parse(url)

  return !!parsed && !parsed.username && !parsed.password
}

const text = (value: unknown): CuaToolResult => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2),
    },
  ],
})

function safeDescription(page: WebContents) {
  const tab = tabs.get(page)

  if (!tab || captureHeld() || !tab.control.active() || tab.control.stopped)
    return { tab: page.id, unavailable: true }
  if (tab.control.profile.kind !== 'bot') return describe(page)

  return {
    tab: page.id,
    origin: site(page),
    profile: tab.control.profile.name,
    loading: page.isLoading(),
  }
}

/** An agent can only drive tabs it opened in its own conversation. */
const tabs = new Map<WebContents, Tab>()

/** The agents' dock tabs the person has on screen now. */
const onScreen = new Set<string>()
/** The shown dock tabs whose agent waits for the person to leave them, with how to wake it. */
const awaited = new Map<string, () => void>()
const live = setupLive(tabs, show, close, isClosingOrAncestorClosing, awaited, (dockTab) =>
  onScreen.has(dockTab),
)
/** The app windows whose hiding, which the renderer never reports, wakes the agents waiting there. */
const hideWatched = new WeakSet<BrowserWindow>()

type IdleCloseLeaseRecord = {
  dockTab: string
  expectedSender: WebContents
  commit: () => boolean
}

/** Active idle-close leases awaiting synchronous renderer IPC confirmation before tab removal. */
const activeIdleCloseLeases = new Map<string, IdleCloseLeaseRecord>()
/** Tabs whose idle close was committed by main/renderer; blocks commands until destroyed even on post-commit timeout. */
const committedClosing = new WeakSet<WebContents>()
/** Descendant popups whose closing ancestor already emitted `destroyed`; blocks commands until their own `destroyed`. */
const inheritedClosing = new WeakSet<WebContents>()

/** Upper bound to wait for React to unmount a removed dock tab's webview before forcing guest teardown. */
export const TEARDOWN_FALLBACK_TIMEOUT_MS = 5_000

/** Grace window after `webContents.close()` before escalating to `destroy()`. */
export const TEARDOWN_DESTROY_ESCALATION_MS = 1_000
const teardownFallbackTimers = new WeakMap<WebContents, ReturnType<typeof setTimeout>>()
let preAttachTokenSeq = 0

const idleReaper = createBrowserIdleReaper<WebContents, Tab>({
  entries: () => tabs.entries(),
  isOnScreen: (_contents, tab) => isTrackedTabOnScreen(tabs, onScreen, tab),
  isAwaited: (_contents, tab) => isTrackedTabAwaited(tabs, awaited, tab),
  isBusy: (contents) =>
    !!tabs.get(contents)?.control.release ||
    isRecordingTab(contents) ||
    committedClosing.has(contents),
  ancestors: (contents) => ancestorsOf(tabs, contents),
  descendants: (contents) => descendantsOf(tabs, contents),
  close: (contents, tab, lease) => closeIdleTab(contents, tab, lease),
})

stopOnWillQuit(app, () => idleReaper.stop())

/** Runs one idle-tab sweep now (exported for deterministic tests). */
export const sweepIdleBrowserTabs = (now?: number) => idleReaper.sweep(now)

/** Stops the background idle-tab sweep timer until an explicit resume (exported for runtime teardown/tests). */
export const stopIdleBrowserReaper = () => idleReaper.stop()

/** Explicitly resumes the idle-tab reaper after a prior stop (exported for runtime start/tests). */
export const resumeIdleBrowserReaper = () => idleReaper.resume()

/** Whether the background idle-tab sweep timer is currently active (exported for tests). */
export const isIdleBrowserReaperRunning = () => idleReaper.isRunning()

/** Whether the idle-tab reaper is explicitly paused/stopped (exported for tests). */
export const isIdleBrowserReaperStopped = () => idleReaper.isStopped()

function touchDockTab(dockTab: string): void {
  for (const [contents, tab] of tabs) {
    if (tab.dockTab === dockTab && !isClosingOrAncestorClosing(contents)) {
      idleReaper.touch(contents)
    }
  }
}

function clearTeardownFallback(contents: WebContents): void {
  const timer = teardownFallbackTimers.get(contents)

  if (!timer) return
  clearTimeout(timer)
  teardownFallbackTimers.delete(contents)
}

function forceDestroyGuest(contents: WebContents): void {
  if (contents.isDestroyed()) return
  const destroyable = contents as WebContents & { destroy?: () => void }

  try {
    destroyable.destroy?.()
  } catch {
    // Keep committedClosing guard active if Electron refuses to destroy the guest.
  }
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref()
  }
}

function scheduleTeardownFallback(contents: WebContents): void {
  if (contents.isDestroyed() || teardownFallbackTimers.has(contents)) return
  const timer = setTimeout(() => {
    teardownFallbackTimers.delete(contents)
    if (contents.isDestroyed()) return
    // Store already removed the tab, yet the renderer never unmounted its webview:
    // try `close()` first, then escalate to `destroy()` if `close()` throws or does not emit `destroyed`.
    const closeable = contents as WebContents & {
      close?: (opts?: { waitForBeforeUnload?: boolean }) => void
      destroy?: () => void
    }

    if (typeof closeable.close !== 'function') {
      forceDestroyGuest(contents)

      return
    }
    let closeThrew = false

    try {
      closeable.close({ waitForBeforeUnload: false })
    } catch {
      closeThrew = true
    }
    if (contents.isDestroyed()) return
    if (closeThrew) {
      forceDestroyGuest(contents)

      return
    }
    const escalationTimer = setTimeout(() => {
      teardownFallbackTimers.delete(contents)
      forceDestroyGuest(contents)
    }, TEARDOWN_DESTROY_ESCALATION_MS)

    unrefTimer(escalationTimer)
    teardownFallbackTimers.set(contents, escalationTimer)
  }, TEARDOWN_FALLBACK_TIMEOUT_MS)

  unrefTimer(timer)
  teardownFallbackTimers.set(contents, timer)
}

/** True while `contents` or any ancestor opener in its chain has a committed idle close in flight. */
function isClosingOrAncestorClosing(contents: WebContents): boolean {
  if (committedClosing.has(contents) || inheritedClosing.has(contents)) return true
  const trackedAncestors = ancestorsOf(tabs, contents)

  for (const ancestor of trackedAncestors) {
    if (committedClosing.has(ancestor) || inheritedClosing.has(ancestor)) return true
  }
  const topmost = trackedAncestors.at(-1) ?? contents
  const detachedOpener = tabs.get(topmost)?.opener

  return (
    detachedOpener !== undefined &&
    (committedClosing.has(detachedOpener) || inheritedClosing.has(detachedOpener))
  )
}

/** The person left a dock tab, or its window closed or hid: wakes its agent if it waits for that. */
function left(dockTab: string): void {
  awaited.get(dockTab)?.()
  awaited.delete(dockTab)
}

function isMainFrameOfExpectedSender(
  event: { sender?: unknown; senderFrame?: unknown },
  expectedSender: WebContents,
): boolean {
  if (event.sender !== expectedSender) return false
  const expectedMainFrame = (expectedSender as { mainFrame?: unknown }).mainFrame

  if (event.senderFrame !== undefined || expectedMainFrame !== undefined) {
    return event.senderFrame === expectedMainFrame
  }

  return true
}

// Synchronous renderer gate: an idle tab close only executes if the target window's main frame commits its lease.
ipcMain.on('browser:confirmIdleTabClose', (event, tabId: unknown, requestId: unknown) => {
  if (typeof tabId !== 'string' || typeof requestId !== 'string') {
    event.returnValue = false

    return
  }
  const entry = activeIdleCloseLeases.get(requestId)

  event.returnValue =
    entry?.dockTab === tabId && isMainFrameOfExpectedSender(event, entry.expectedSender)
      ? entry.commit()
      : false
})

// The renderer reports the person coming to an agent's dock tab and leaving it, which closing it does too.
ipcMain.on('browser:agentTabOnScreen', (_event, tab: unknown, shown: unknown) => {
  if (typeof tab !== 'string') return
  if (shown === true) {
    onScreen.add(tab)
    touchDockTab(tab)
    live.refresh()

    return
  }
  onScreen.delete(tab)
  touchDockTab(tab)
  left(tab)
  live.refresh()
})

/** Whether the popups `contents` opens stay hidden: it is an agent's tab the person is not looking at. */
export function opensHiddenPopups(contents: WebContents): boolean {
  const tab = tabs.get(contents)

  return tab?.dockTab !== undefined && !(onScreen.has(tab.dockTab) && tab.window.isVisible())
}

/** The browser tabs this conversation opened. */
function browserTabs(conversation: string, team: string, botId?: string): WebContents[] {
  return [...tabs].flatMap(([contents, tab]) =>
    tab.conversation === conversation &&
    tab.team === team &&
    tab.botId === botId &&
    tab.control.active()
      ? [contents]
      : [],
  )
}

/**
 * Makes `contents` one of a conversation's tabs. A popup its page opens is one too,
 * hidden with it (webview-guard.ts), so the agent drives it like any tab and it
 * comes on screen with its opener.
 */
function track(contents: WebContents, tab: Tab): void {
  tabs.set(contents, tab)
  live.track(contents, tab)
  if (tab.dockTab) markBotBrowserAudio(contents)
  idleReaper.touch(contents)
  attachAgentAdblock(contents)
  // Its downloads are saved with no save dialog, which the agent could not answer, where the
  // person looks for downloads, and a notice in the window tells them.
  saveDownloadsOf(
    contents,
    tab.conversation,
    () => app.getPath('downloads'),
    (file, state) => showDownloadNotice(tab.window, file, state),
  )
  contents.once('destroyed', () => {
    clearTeardownFallback(contents)
    if (isClosingOrAncestorClosing(contents)) {
      for (const [descendant] of descendantsOf(tabs, contents)) {
        inheritedClosing.add(descendant)
      }
    }
    tabs.delete(contents)
    committedClosing.delete(contents)
    inheritedClosing.delete(contents)
    idleReaper.forget(contents)
    discardRecording(contents)
    if (tab.dockTab) left(tab.dockTab)
  })
  if (tab.dockTab && !hideWatched.has(tab.window))
    tab.window.on('hide', () => {
      for (const other of tabs.values())
        if (other.window === tab.window && other.dockTab) left(other.dockTab)
    })
  hideWatched.add(tab.window)
  contents.on('did-create-window', (popup) => {
    // Never shown just to hide again: a window flashed this way may never paint, so its page can
    // never be captured (#4305).
    popup.once('ready-to-show', () => popup.setOpacity(1))
    track(popup.webContents, {
      conversation: tab.conversation,
      dock: tab.dock,
      team: tab.team,
      window: popup,
      opener: contents,
      control: tab.control,
      botId: tab.botId,
    })
  })
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** With no window open, create a hidden host. It may restore an unrelated chat until show. */
async function openTab(
  url: string,
  conversation: string,
  dock: string,
  team: string,
  botId?: string,
  signal?: AbortSignal,
) {
  const window = focusedAppWindow() ?? createWindow(undefined, { hidden: true })

  if (window.isDestroyed()) return null
  const lease = await agentProfile(window.webContents, team, conversation, botId)

  if (lease.grant && !(await lease.grant.request(new URL(url).origin))) return null
  const deadline = Date.now() + HOST_TIMEOUT_MS

  for (;;) {
    if (!lease.active() || signal?.aborted || captureHeld() || window.isDestroyed()) return null
    const preAttachToken = `agent-tab-${String(++preAttachTokenSeq)}`
    // Pre-register before ask() with exact token so will-attach-webview / web-contents-created applies adblock before loadURL.
    const disposePreAttach = prepareAgentWebviewAdblock({
      app,
      host: window.isDestroyed() ? undefined : window.webContents,
      session: lease.browser,
      url,
      token: preAttachToken,
    })

    try {
      // A window still loading, or signed out, has no workspace to answer yet.
      const opened = await ask<{ tab: string; id: number }>(
        window,
        'nuphosOpenAgentTab',
        [
          dock,
          team,
          url,
          preAttachToken,
          { ...lease.profile, partition: partitionOf(lease.profile) },
        ],
        ATTACH_TIMEOUT_MS,
      )
      const contents = opened && webContents.fromId(opened.id)

      if (opened && contents) {
        if (
          !lease.active() ||
          signal?.aborted ||
          captureHeld() ||
          contents.session !== lease.browser ||
          contents.hostWebContents !== window.webContents
        ) {
          contents.close()

          return null
        }
        track(contents, {
          conversation,
          dock,
          team,
          window,
          dockTab: opened.tab,
          botId,
          control: { ...lease, epoch: 0, step: 'open', busy: false },
        })

        return contents
      }
    } finally {
      disposePreAttach()
    }
    if (window.isDestroyed() || Date.now() > deadline) return null
    await delay(500)
  }
}

/**
 * Puts a tab on screen, with the sign-in popups its page opened, and theirs, above it. Fails
 * if the person closed its dock tab or moved it out of the conversation's dock.
 */
async function show(
  contents: WebContents,
  tab: Tab,
  observe = false,
): Promise<CuaToolResult | undefined> {
  const { conversation, dock, team, dockTab } = tab

  idleReaper.touch(contents)
  if (dockTab) {
    const visibility = await ask<'visible' | 'background'>(tab.window, 'nuphosShowAgentTab', [
      dock,
      dockTab,
    ])

    if (!visibility || tab.window.isDestroyed()) return failed('The tab is no longer in this dock.')
    if (!observe && !tab.control.release)
      awaited.set(dockTab, () => handBack(team, conversation, contents.id))
    if (visibility === 'background' && tab.window.isVisible())
      return text('The tab is ready in its dock. The person is viewing another conversation.')
    if (visibility === 'background')
      tab.window.webContents.send('agent:focus-session', { sessionId: dock, teamId: team, dockTab })
  }
  raiseWindow(tab.window)
  for (const [popup, popupTab] of tabs)
    if (popupTab.opener === contents && !isClosingOrAncestorClosing(popup))
      await show(popup, popupTab, observe)
}

function waitForDestroyed(contents: WebContents, signal?: AbortSignal): Promise<void> {
  if (contents.isDestroyed() || signal?.aborted) return Promise.resolve()

  return new Promise((resolve) => {
    const onDestroyed = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const onAbort = () => {
      if (typeof contents.off === 'function') contents.off('destroyed', onDestroyed)
      else contents.removeListener('destroyed', onDestroyed)
      resolve()
    }

    contents.once('destroyed', onDestroyed)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Revalidates idle eligibility and enforces atomic lease commit before closing a live tab. */
async function closeIdleTab(
  contents: WebContents,
  tab: Tab,
  lease: IdleCloseLease,
): Promise<boolean> {
  const stillEligible = () =>
    !lease.signal.aborted &&
    lease.canClose() &&
    tabs.has(contents) &&
    !isTrackedTabOnScreen(tabs, onScreen, tab) &&
    !isTrackedTabAwaited(tabs, awaited, tab) &&
    !idleReaper.isInFlight(contents) &&
    !isRecordingTab(contents)

  if (contents.isDestroyed()) {
    tabs.delete(contents)
    idleReaper.forget(contents)

    return true
  }
  if (!stillEligible()) {
    lease.revoke()

    return false
  }
  if (!tab.dockTab) {
    if (!lease.commit()) return false
    committedClosing.add(contents)
    const closed = await close(contents, tab, { onlyIfHidden: true })

    if (!closed) committedClosing.delete(contents)

    return closed
  }
  const dockTabId = tab.dockTab
  let committed = false
  const record: IdleCloseLeaseRecord = {
    dockTab: dockTabId,
    expectedSender: tab.window.webContents,
    commit: () => {
      if (!stillEligible() || !lease.commit()) return false
      committed = true
      committedClosing.add(contents)

      return true
    },
  }

  activeIdleCloseLeases.set(lease.requestId, record)
  try {
    return await close(contents, tab, {
      onlyIfHidden: true,
      closeRequestId: lease.requestId,
      signal: lease.signal,
      canClose: stillEligible,
      onTargetWindow: (target) => {
        record.expectedSender = target
      },
      onTimeout: () => lease.revoke(),
      waitForCommittedExit: (signal) => waitForDestroyed(contents, signal),
      onConfirmedClosed: () => {
        if (!committed) return
        awaited.delete(dockTabId)
        if (!contents.isDestroyed()) {
          committedClosing.add(contents)
          scheduleTeardownFallback(contents)
        }
      },
      onConfirmedNotClosed: () => {
        if (committed) committedClosing.delete(contents)
      },
    })
  } finally {
    lease.revoke()
    activeIdleCloseLeases.delete(lease.requestId)
  }
}

/** Ends a tab: its dock tab, or its popup window. Keeps tracking if the renderer refuses or fails. */
async function close(
  contents: WebContents,
  tab: Tab,
  options?: CloseDockTabOptions,
): Promise<boolean> {
  if (!tab.dockTab) {
    if (options?.signal?.aborted || (options?.canClose && !options.canClose())) return false
    if (options?.onlyIfHidden && !tab.window.isDestroyed() && tab.window.isVisible()) return false
    if (!tab.window.isDestroyed()) tab.window.destroy()
    if (contents.isDestroyed()) {
      tabs.delete(contents)
      idleReaper.forget(contents)

      return true
    }
    if (tab.window.isDestroyed()) {
      committedClosing.add(contents)
      scheduleTeardownFallback(contents)

      return true
    }

    return false
  }
  const waiter = awaited.get(tab.dockTab)

  if (!options?.onlyIfHidden) awaited.delete(tab.dockTab)
  const result = await closeDockTab(
    { action: 'close', session: tab.dock, team: tab.team, dockTab: tab.dockTab },
    options,
  )

  if (result.isError && !contents.isDestroyed()) {
    if (!options?.onlyIfHidden && waiter) awaited.set(tab.dockTab, waiter)

    return false
  }
  awaited.delete(tab.dockTab)
  if (contents.isDestroyed()) {
    tabs.delete(contents)
    idleReaper.forget(contents)

    return true
  }
  // Renderer confirmed the tab left the store, but the guest webContents has not emitted `destroyed` yet.
  // Keep tracking and protection until native `destroyed`, with a bounded fallback to force-close orphans.
  committedClosing.add(contents)
  scheduleTeardownFallback(contents)

  return true
}

async function runTabAction(
  contents: WebContents,
  tab: Tab,
  call: BrowserCall,
): Promise<CuaToolResult> {
  if (call.action === 'handoff') {
    await live.take(tab.control, call.signal)

    return text('Control is with the person. Wait for explicit hand-back and look again.')
  }
  const grant = tab.control.grant

  if (grant && call.action !== 'show') {
    const initial = site(contents)
    const destination = call.action === 'navigate' ? URL.parse(call.url ?? '')?.origin : initial
    const epoch = tab.control.epoch

    if (
      !destination ||
      !(await grant.request(destination)) ||
      epoch !== tab.control.epoch ||
      call.signal?.aborted ||
      captureHeld() ||
      tab.control.stopped ||
      contents.isDestroyed() ||
      site(contents) !== initial
    )
      return failed('The person must authorize the site.')
    if ((call.action === 'act' || call.action === 'navigate') && !grant.permits(destination, true))
      return failed('This tab is read only.')
  }
  if (call.action === 'act' || call.action === 'look' || call.action === 'verify') {
    const epoch = tab.control.epoch
    const allowed = () =>
      !captureHeld() &&
      !call.signal?.aborted &&
      tab.control.active() &&
      tab.control.epoch === epoch &&
      !tab.control.stopped &&
      !contents.isDestroyed() &&
      !isClosingOrAncestorClosing(contents) &&
      (!grant || grant.permits(site(contents), call.action === 'act'))
    const result = await runStructured(contents, call, allowed, async (description, action) => {
      const attempt = action === 'click' ? tab.control.clicks?.prepare(description) : undefined
      const label = action === 'click' ? t('Click') : action === 'fill' ? t('Fill') : t('Select')
      const warning = attempt?.repeat
        ? t('This click may have worked already. Check the result before allowing it again.')
        : ''
      const ok = await live.approve(
        contents,
        tab,
        [warning, label, description].filter(Boolean).join('\n'),
      )

      return ok && allowed() && (!attempt || attempt.commit())
    })

    if (captureHeld() || tab.control.stopped || call.signal?.aborted)
      return failed('Control changed. Look again.')

    if (
      call.action === 'verify' &&
      result &&
      typeof result === 'object' &&
      'matched' in result &&
      result.matched === true
    )
      tab.control.clicks?.verified()

    return withDownloadNews(call.session, text(result))
  }
  if (
    tab.control.profile.kind === 'bot' &&
    ['eval', 'record_start', 'record_stop'].includes(call.action)
  )
    return failed('This profile only accepts structured actions. Use look, act, verify or handoff.')
  if (call.action === 'navigate') {
    const { url } = call

    if (!isHttp(url)) return failed('url must be an http(s) URL.')
    // A failed load still leaves the tab on its error page, which `describe` reports.
    await unthrottled(contents, () =>
      onPage(contents, contents.loadURL(url), { ms: LOAD_TIMEOUT_MS }),
    ).catch(() => {})

    return text(safeDescription(contents))
  }
  if (call.action === 'eval') {
    if (!call.script) return failed('script is required.')
    // A user gesture lets the script click through what only a real click may open.
    const { script } = call
    const value: unknown = await unthrottled(contents, async () => {
      const result: unknown = await onPage(contents, contents.executeJavaScript(script, true), {
        untilNavigation: true,
      })

      await loaded(contents)

      return result
    })

    return withDownloadNews(call.session, text(value === undefined ? 'undefined' : value))
  }
  if (call.action === 'show') {
    const missing = await show(contents, tab)

    if (missing) return missing

    return text(
      `Tab ${String(contents.id)} is on this computer's screen; the person leaving or closing it wakes you.`,
    )
  }
  if (call.action === 'record_start') {
    // A recorded page keeps running at full speed until record_stop.
    contents.setBackgroundThrottling(false)
    await startRecording(contents, call.video ? openVideoWindow : undefined)

    return text(`Recording tab ${String(contents.id)}. Use the page, then call record_stop.`)
  }
  if (call.action === 'record_stop') {
    contents.setBackgroundThrottling(true)

    return text(
      await stopRecording(contents, {
        dir: path.join(app.getPath('userData'), 'har'),
        creator: { name: 'Nuphos Desktop', version: app.getVersion() },
      }),
    )
  }
  if (call.action !== 'screenshot') return failed('Unsupported browser action.')
  if (tab.control.profile.kind === 'bot' && !(await live.approve(contents, tab, t('Screenshot'))))
    return failed('Screenshot not approved.')
  const image = await unthrottled(contents, () => onPage(contents, contents.capturePage()))

  if (image.isEmpty())
    return failed('The tab painted nothing to capture. eval still reads its page.')

  return {
    content: [
      { type: 'image', mimeType: 'image/jpeg', data: onWhite(image).toJPEG(80).toString('base64') },
      { type: 'text', text: JSON.stringify(safeDescription(contents)) },
    ],
  }
}

async function focusTrackedDockTab(call: BrowserCall): Promise<CuaToolResult> {
  const matched =
    call.dockTab !== undefined
      ? [...tabs].find(([, tab]) => tab.dockTab === call.dockTab)?.[0]
      : undefined

  if (!matched) return focusDockTab(call)
  if (idleReaper.hasPendingClose(matched)) await idleReaper.awaitPendingClose(matched)
  if (isClosingOrAncestorClosing(matched)) {
    return failed(`Tab ${String(call.dockTab)} is closing after an idle sweep.`)
  }
  if (!tabs.has(matched) || matched.isDestroyed()) return focusDockTab(call)

  return idleReaper.withActivity(matched, () => focusDockTab(call))
}

/** Runs one `local_browser` action against the workspace's browser tabs. */
export async function runBrowserCall(call: BrowserCall): Promise<CuaToolResult> {
  // Without a conversation, tabs nobody opened (the app's own renderer included) would match.
  if (!call.session) return failed('session is required.')
  if (captureHeld() || call.signal?.aborted)
    return failed('Private step in progress. Wait for the person.')
  if (call.action === 'status')
    return text({
      actions: [
        'tabs',
        'open',
        'navigate',
        'look',
        'act',
        'verify',
        'show',
        'handoff',
        'stop',
        'close',
        'screenshot',
      ],
      profile: 'isolated',
      approval: 'per action',
      privateHandoff: true,
    })
  if (call.action === 'tabs') {
    const list = browserTabs(call.session, call.team, call.botId).filter(
      (c) => !isClosingOrAncestorClosing(c) && !tabs.get(c)?.control.stopped,
    )

    for (const c of list) idleReaper.touch(c)

    return withDownloadNews(call.session, text(list.map(safeDescription)))
  }
  if (call.action === 'dock') return dockMirrorOf(call)
  if (call.action === 'focus') return focusTrackedDockTab(call)
  // The iPhone closes a dock tab by its workspace id; an agent closes its own tab.
  if (call.action === 'close' && call.dockTab !== undefined) return closeDockTab(call)
  if (call.action === 'dock_open') return openDockTab(call)
  if (call.action === 'fetch') return proxyFetch(call)
  if (call.action === 'open') {
    if (!isHttp(call.url)) return failed('url must be an http(s) URL.')
    const contents = await openTab(
      call.url,
      call.session,
      call.dock ?? call.session,
      call.team,
      call.botId,
      call.signal,
    )

    if (!contents) return failed('Could not open the browser tab in Desktop.')
    const tab = tabs.get(contents)

    if (tab) live.begin(tab, call.action, call.turn, call.operationId)
    await idleReaper.withActivity(contents, () => loaded(contents))

    return text(safeDescription(contents))
  }
  const contents = browserTabs(call.session, call.team, call.botId).find((c) => c.id === call.tab)

  if (!contents || !tabs.has(contents))
    return failed(
      `Tab ${String(call.tab)} is not one this conversation opened; list its tabs with action "tabs".`,
    )
  // Serialize with any pending idle close so a command never starts on a closing tab.
  if (idleReaper.hasPendingClose(contents)) await idleReaper.awaitPendingClose(contents)
  if (isClosingOrAncestorClosing(contents)) {
    return failed(`Tab ${String(call.tab)} is closing after an idle sweep.`)
  }
  const tab = tabs.get(contents)

  if (!tab || contents.isDestroyed())
    return failed(
      `Tab ${String(call.tab)} is not one this conversation opened; list its tabs with action "tabs".`,
    )
  if (captureHeld() || call.signal?.aborted || tab.control.stopped || !tab.control.active())
    return failed('Control changed.')
  if (call.action === 'stop')
    return (await live.stop(tab.control)) ? text('Stopped.') : failed('Could not stop tab.')
  if (tab.control.busy)
    return failed('A browser action is already in progress. Wait for its result.')
  if (call.action === 'close') {
    const closed = await close(contents, tab)

    return closed
      ? text(`Closed tab ${String(contents.id)}.`)
      : failed(`Could not close tab ${String(contents.id)} in Desktop.`)
  }

  tab.control.busy = true
  live.begin(tab, call.action, call.turn, call.operationId)
  try {
    const result = await idleReaper.withActivity(contents, () => runTabAction(contents, tab, call))

    if (
      call.action !== 'handoff' &&
      (captureHeld() || call.signal?.aborted || tab.control.stopped || !tab.control.active())
    ) {
      live.fail(tab)

      return failed('Control changed. Look again.')
    }
    if (result.isError) live.fail(tab)

    return result
  } catch (error) {
    live.fail(tab)
    throw error
  } finally {
    tab.control.busy = false
  }
}
