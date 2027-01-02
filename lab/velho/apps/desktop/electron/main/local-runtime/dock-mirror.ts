// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A conversation's dock as the iPhone mirrors it: every tab with its page, the
// one in front, and New Tab's Recent, read from each window's workspace store;
// and the phone's changes to it (show a tab here, close one, open a page).
import { profileSessions } from '../../mexerica/browser-profiles/bridge.ts'
import { BrowserWindow } from 'electron'

import { brandText } from '../../../src/mexerica/brand.ts'
import { raiseWindow } from '../../window-raise.ts'
import { browserSession } from '../browser-extensions/manage.ts'

import { failed } from './cua-host.ts'

import type { BrowserCall } from './browser-stream.ts'
import type { CuaToolResult } from './cua-host.ts'
import type { WebContents } from 'electron'

const text = (value: unknown): CuaToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }],
})

/** How long a window's renderer may take to answer; one with no workspace yet never does. */
const ANSWER_TIMEOUT_MS = 5_000

/** Upper bound to wait after a renderer commits an idle close before returning cleanly. */
export const POST_COMMIT_CLOSE_TIMEOUT_MS = 5_000

type DockTabEntry = { id: string; kind: string; title: string; href: string; url?: string }
type DockMirror = {
  tabs: DockTabEntry[]
  activeTabId: string | null
  recent: { href: string; title: string; url?: string }[]
}

/** `window.<fn>(...args)` in a window's renderer, or null if it is missing or too slow. */
export async function ask<T>(
  window: BrowserWindow,
  fn: string,
  args: unknown[],
  ms = ANSWER_TIMEOUT_MS,
): Promise<T | null> {
  const call = `window.${fn}?.(${args.map((arg) => JSON.stringify(arg)).join(', ')}) ?? null`
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })

  try {
    const answer = (window.webContents.executeJavaScript(call) as Promise<T | null>).catch(
      () => null,
    )

    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

// A browser popup and an extension's page are windows on the browser session; only the app's own answer.
const windows = () =>
  BrowserWindow.getAllWindows().filter(
    (window) =>
      !window.isDestroyed() &&
      !profileSessions.has(window.webContents.session) &&
      window.webContents.session !== browserSession(),
  )

/** Each window's view of the conversation's dock, with the window it came from. */
async function mirrors(call: BrowserCall) {
  const found: { window: BrowserWindow; mirror: DockMirror }[] = []

  for (const window of windows()) {
    const mirror = await ask<DockMirror>(window, 'nuphosDockMirror', [call.session, call.team])

    if (mirror) found.push({ window, mirror })
  }

  return found
}

/** The dock across this Mac's windows: its tabs once each, the front tab and Recent from the first. */
export async function dockMirrorOf(call: BrowserCall): Promise<CuaToolResult> {
  const found = await mirrors(call)
  const tabs = new Map<string, DockTabEntry>()

  for (const { mirror } of found)
    for (const tab of mirror.tabs) if (!tabs.has(tab.id)) tabs.set(tab.id, tab)
  const first = found.find(({ mirror }) => mirror.tabs.length > 0) ?? found[0]

  return text({
    tabs: [...tabs.values()],
    activeTabId: first?.mirror.activeTabId ?? null,
    recent: found[0]?.mirror.recent ?? [],
  })
}

/** The web addresses of the conversation's dock tabs, across this Mac's windows. */
export async function dockTabUrls(call: BrowserCall): Promise<string[]> {
  return (await mirrors(call)).flatMap(({ mirror }) =>
    mirror.tabs.flatMap((tab) => (tab.url ? [tab.url] : [])),
  )
}

/** The window holding one of the conversation's dock tabs. */
async function windowWith(call: BrowserCall) {
  return (await mirrors(call)).find(({ mirror }) =>
    mirror.tabs.some((tab) => tab.id === call.dockTab),
  )?.window
}

const notInDock = (call: BrowserCall) =>
  failed(`Tab ${String(call.dockTab)} is not in this conversation's dock.`)

/** Shows a dock tab on this Mac: its window, its chat, its tab. */
export async function focusDockTab(call: BrowserCall): Promise<CuaToolResult> {
  const window = call.dockTab ? await windowWith(call) : undefined

  if (!window) return notInDock(call)
  if (!raiseWindow(window)) return failed(brandText('No Nuphos window is showing this tab.'))
  window.webContents.send('agent:focus-session', {
    sessionId: call.session,
    teamId: call.team,
    dockTab: call.dockTab,
  })

  return text({ id: call.dockTab })
}

export type CloseDockTabOptions = {
  onlyIfHidden?: boolean
  closeRequestId?: string
  signal?: AbortSignal
  canClose?: () => boolean
  /** Binds the idle-close lease to the exact target renderer WebContents before dispatching. */
  onTargetWindow?: (target: WebContents) => void
  /** Revokes an uncommitted close on timeout; returns false when already committed so we wait boundedly. */
  onTimeout?: () => boolean
  /** Resolves if a committed close destroys the page before executeJavaScript settles; cleans up on signal abort. */
  waitForCommittedExit?: (signal: AbortSignal) => Promise<void>
  /** Called if the renderer explicitly confirms the tab was removed (even after post-commit timeout). */
  onConfirmedClosed?: () => void
  /** Called if the renderer explicitly confirms the tab was not removed (even after post-commit timeout). */
  onConfirmedNotClosed?: () => void
  timeoutMs?: number
  postCommitTimeoutMs?: number
}

async function askClose(
  window: BrowserWindow,
  args: unknown[],
  options?: CloseDockTabOptions,
): Promise<boolean | null> {
  const call = `window.nuphosCloseDockTab?.(${args.map((arg) => JSON.stringify(arg)).join(', ')}) ?? null`
  const answer = (window.webContents.executeJavaScript(call) as Promise<boolean | null>)
    .then((result) => {
      if (result === true) options?.onConfirmedClosed?.()
      else if (result === false) options?.onConfirmedNotClosed?.()

      return result
    })
    .catch(() => null)
  let preCommitTimer: ReturnType<typeof setTimeout> | undefined
  let postCommitTimer: ReturnType<typeof setTimeout> | undefined
  const exitWaitController = new AbortController()
  const late = new Promise<boolean | null>((resolve) => {
    preCommitTimer = setTimeout(() => {
      if (options?.onTimeout && !options.onTimeout()) {
        void options.waitForCommittedExit?.(exitWaitController.signal).then(() => {
          if (!exitWaitController.signal.aborted) resolve(true)
        })
        postCommitTimer = setTimeout(
          () => resolve(null),
          options.postCommitTimeoutMs ?? POST_COMMIT_CLOSE_TIMEOUT_MS,
        )

        return
      }
      resolve(null)
    }, options?.timeoutMs ?? ANSWER_TIMEOUT_MS)
  })

  try {
    return await Promise.race([answer, late])
  } finally {
    exitWaitController.abort()
    clearTimeout(preCommitTimer)
    clearTimeout(postCommitTimer)
  }
}

/** Closes a dock tab from the phone, as its × does on the Mac. */
export async function closeDockTab(
  call: BrowserCall,
  options?: CloseDockTabOptions,
): Promise<CuaToolResult> {
  const cancelled = () =>
    Boolean(options?.signal?.aborted) || (options?.canClose !== undefined && !options.canClose())

  if (cancelled()) {
    options?.onTimeout?.()

    return failed('Tab close cancelled.')
  }
  const window = call.dockTab ? await windowWith(call) : undefined

  if (cancelled()) {
    options?.onTimeout?.()

    return failed('Tab close cancelled.')
  }
  if (!window) {
    options?.onTimeout?.()

    return notInDock(call)
  }
  options?.onTargetWindow?.(window.webContents)
  const rendererOptions =
    options?.onlyIfHidden || options?.closeRequestId !== undefined
      ? {
          ...(options.onlyIfHidden ? { onlyIfHidden: true } : {}),
          ...(options.closeRequestId !== undefined
            ? { closeRequestId: options.closeRequestId }
            : {}),
        }
      : undefined
  const args = rendererOptions
    ? [call.session, call.dockTab, rendererOptions]
    : [call.session, call.dockTab]
  const closed = await askClose(window, args, options)

  return closed ? text({ closed: call.dockTab }) : notInDock(call)
}

/**
 * Opens a page in the conversation's dock from the phone: an app path from New
 * Tab or history, or a workspace page by its key. The renderer refuses another
 * team's path. Answers the new tab's id.
 */
export async function openDockTab(call: BrowserCall): Promise<CuaToolResult> {
  const target = call.href ? { href: call.href } : call.page ? { page: call.page } : null

  if (!target) return failed('href or page is required.')
  for (const window of windows()) {
    const id = await ask<string>(window, 'nuphosOpenDockTab', [call.session, call.team, target])

    if (id) return text({ id })
  }

  return failed(
    brandText(
      'No Nuphos window could open it. Nuphos Desktop needs a window signed in to this team.',
    ),
  )
}
