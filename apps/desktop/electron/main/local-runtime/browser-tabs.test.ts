// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, mock, test } from 'node:test'

import { DEFAULT_IDLE_TTL_MS } from '../../mexerica/browser-idle-reaper.ts'

import type { BrowserCall } from './browser-stream.ts'
import type {
  isIdleBrowserReaperRunning as IsIdleBrowserReaperRunning,
  isIdleBrowserReaperStopped as IsIdleBrowserReaperStopped,
  opensHiddenPopups as OpensHiddenPopups,
  resumeIdleBrowserReaper as ResumeIdleBrowserReaper,
  runBrowserCall as RunBrowserCall,
  stopIdleBrowserReaper as StopIdleBrowserReaper,
  sweepIdleBrowserTabs as SweepIdleBrowserTabs,
  TEARDOWN_DESTROY_ESCALATION_MS as TeardownDestroyEscalationMs,
  TEARDOWN_FALLBACK_TIMEOUT_MS as TeardownFallbackTimeoutMs,
} from './browser-tabs.ts'
import type { CloseDockTabOptions } from './dock-mirror.ts'

type RequestListener = (
  details: { url: string; webContentsId?: number; resourceType?: string },
  callback: (response: { cancel?: boolean }) => void,
) => void

const app = new EventEmitter()
const beforeRequestListeners: RequestListener[] = []
const browserSession = {
  webRequest: {
    onBeforeRequest: (_filter: { urls: string[] }, listener: RequestListener) => {
      beforeRequestListeners.push(listener)
    },
  },
}
/** The hand-backs the app reported to the server: route and body. */
const handBacks: { route: string; body: unknown }[] = []
const windows: Window[] = []
/** The main process's IPC listeners, by channel. */
const ipc = new Map<string, (event: unknown, ...args: unknown[]) => void>()
/** The dock tabs `show` focused, and the ones the agent closed. */
const focused: unknown[] = []
const closedDockTabs: unknown[] = []
/** The app window the user last focused, whose dock takes an agent's tabs. */
let appWindow: Window | null = null
let runBrowserCall: typeof RunBrowserCall
let opensHiddenPopups: typeof OpensHiddenPopups
let sweepIdleBrowserTabs: typeof SweepIdleBrowserTabs
let stopIdleBrowserReaper: typeof StopIdleBrowserReaper
let resumeIdleBrowserReaper: typeof ResumeIdleBrowserReaper
let isIdleBrowserReaperRunning: typeof IsIdleBrowserReaperRunning
let isIdleBrowserReaperStopped: typeof IsIdleBrowserReaperStopped
let teardownDestroyEscalationMs: typeof TeardownDestroyEscalationMs
let teardownFallbackTimeoutMs: typeof TeardownFallbackTimeoutMs
let closeDockTabOverride:
  | ((
      call: { dockTab: string },
      options?: CloseDockTabOptions,
    ) => Promise<{ content: unknown[]; isError?: boolean }>)
  | null = null
let askHook:
  ((window: Window, url: string, page: Page, token: string) => Promise<void> | void) | null = null

// Bridge the main process to a real pane for the delayed show race.
type TestPane = {
  select: (id: string) => void
  show: (id: string, tabId: string) => string | null | undefined
  state: () => {
    sessionId: string | null
    buckets: Record<string, { dockOpen: boolean; activeTabId: string | null }>
  }
  dispose: () => void
}
let pane: TestPane | undefined
let currentChat = ''

let nextId = 1

/** A tab's page, which loads whatever it is asked to and finishes when a test says so. */
class Page extends EventEmitter {
  readonly id = nextId++
  readonly mainFrame = { frameId: this.id }
  readonly sent: unknown[][] = []
  send(...args: unknown[]) {
    this.sent.push(args)
  }
  url = ''
  loading = false
  throttled = true
  /** Whether the page was painting freely when it was captured. */
  throttledAtCapture: boolean | undefined
  /** Whether its window was too, for a dock tab's page. */
  hostThrottledAtCapture: boolean | undefined
  /** What the page's script resolves to; never settles unless a test says so. */
  script = new Promise<unknown>(() => {})
  readonly session: unknown
  readonly hostWebContents: Page | null
  constructor(session: unknown, host: Page | null = null) {
    super()
    this.session = session
    this.hostWebContents = host
  }
  destroyed = false
  isDestroyed = () => this.destroyed
  /** Its debugger, which answers every command at once. */
  readonly debugger = Object.assign(new EventEmitter(), {
    attached: false,
    attach(this: { attached: boolean }) {
      this.attached = true
    },
    detach(this: { attached: boolean }) {
      this.attached = false
    },
    isAttached(this: { attached: boolean }) {
      return this.attached
    },
    sendCommand: () => Promise.resolve({}),
  })
  getURL = () => this.url
  getTitle = () => ''
  audioMuted = false
  isAudioMuted = () => this.audioMuted
  setAudioMuted = (muted: boolean) => {
    this.audioMuted = muted
  }
  isLoading = () => this.loading
  executeJavaScript = () => this.script
  previewSafe = true
  executeJavaScriptInIsolatedWorld = () => Promise.resolve(this.previewSafe)
  getBackgroundThrottling = () => this.throttled
  setBackgroundThrottling = (throttled: boolean) => {
    this.throttled = throttled
  }
  capturePage = () => {
    this.throttledAtCapture = this.throttled
    this.hostThrottledAtCapture = this.hostWebContents?.throttled

    // Two pixels in premultiplied BGRA: one the page left clear, one half-covered in red.
    return Promise.resolve({
      isEmpty: () => false,
      getScaleFactors: () => [1],
      getSize: () => ({ width: 2, height: 1 }),
      toBitmap: () => Buffer.from([0, 0, 0, 0, 0, 0, 128, 128]),
      resize() {
        return this
      },
    })
  }
  loadURL = (url: string) => {
    this.url = url
    this.loading = true

    return new Promise<void>(() => {})
  }
  finish(): void {
    this.loading = false
    this.emit('did-stop-loading')
  }
  closeCalls: ({ waitForBeforeUnload?: boolean } | undefined)[] = []
  close(opts?: { waitForBeforeUnload?: boolean }): void {
    this.closeCalls.push(opts)
    this.destroy()
  }
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('destroyed')
  }
}

class Window extends EventEmitter {
  static readonly getAllWindows = () => windows
  visible = false
  destroyed = false
  readonly webContents: Page
  constructor(options: {
    show?: boolean
    opacity?: number
    webPreferences?: { session?: unknown }
  }) {
    super()
    this.webContents = new Page(options.webPreferences?.session)
    this.visible = options.show !== false
    if (typeof options.opacity === 'number') this.opacity = options.opacity
    windows.push(this)
  }
  isDestroyed = () => this.destroyed
  isMinimized = () => false
  restore() {}
  isVisible = () => this.visible
  show() {
    this.visible = true
  }
  hide() {
    this.visible = false
    this.emit('hide')
  }
  focus() {}
  opacity = 1
  setOpacity(opacity: number) {
    this.opacity = opacity
  }
  /** The user's close button. */
  close() {
    this.destroy()
  }
  destroy() {
    this.destroyed = true
    this.emit('closed')
    this.webContents.destroy()
  }
}

/** Simulates the renderer's synchronous ipcRenderer.sendSync('browser:confirmIdleTabClose', ...). */
function confirmIdleTabCloseIpc(
  tabId: string,
  requestId: string,
  sender: Page | undefined = appWindow?.webContents,
  senderFrame: unknown = sender?.mainFrame,
): boolean {
  const event: { sender?: unknown; senderFrame?: unknown; returnValue?: unknown } = {
    sender,
    senderFrame,
  }

  ipc.get('browser:confirmIdleTabClose')?.(event, tabId, requestId)

  return event.returnValue === true
}
/** Each dock tab's page, by its workspace tab id, as the renderer opened it. */
const dockTabs = new Map<string, Page>()
/** The renderer calls `open` made, with the window each went to. */
const opens: { window: Window; args: unknown[] }[] = []

/** The app window's renderer: opens an agent's page in a dock tab, as `nuphosOpenAgentTab` does. */
async function ask(window: Window, fn: string, args: unknown[]) {
  if (window.isDestroyed()) return null
  if (fn === 'nuphosShowAgentTab') {
    focused.push(args)
    if (pane) return pane.show(String(args[0]), String(args[1]))

    return args[0] === 'background-chat' || args[0] === 'no-window-1' ? 'background' : 'visible'
  }
  if (fn !== 'nuphosOpenAgentTab') return null
  opens.push({ window, args })
  const page = new Page(browserSession, window.webContents)
  const tab = `dock-${String(page.id)}`

  dockTabs.set(tab, page)
  if (askHook) await askHook(window, args[2] as string, page, String(args[3] ?? tab))
  void page.loadURL(args[2] as string)

  return { tab, id: page.id }
}

before(async () => {
  mock.module('electron', {
    namedExports: {
      app,
      BrowserWindow: Window,
      // The JPEG of an image is its pixels, so a test reads what the agent would see.
      nativeImage: { createFromBitmap: (pixels: Buffer) => ({ toJPEG: () => pixels }) },
      ipcMain: {
        on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) =>
          ipc.set(channel, listener),
      },
      net: { request: () => ({}) },
      session: { fromPartition: () => browserSession },
      webContents: {
        getAllWebContents: () => [],
        fromId: (id: number) => [...dockTabs.values()].find((page) => page.id === id),
      },
    },
  })
  mock.module('../browser-extensions/manage.ts', {
    namedExports: { browserSession: () => browserSession },
  })
  mock.module('../windows.ts', {
    namedExports: {
      focusedAppWindow: () => appWindow,
      createWindow: (_restore: unknown, options: { hidden?: boolean }) => {
        appWindow = new Window({ show: !options.hidden })

        return appWindow
      },
    },
  })
  mock.module('./dock-mirror.ts', {
    namedExports: {
      ask,
      dockTabUrls: () => Promise.resolve([]),
      dockMirrorOf: () => ({ content: [] }),
      openDockTab: () => ({ content: [] }),
      focusDockTab: (call: { dockTab: string; session: string }) => {
        // Explicit focus navigates the renderer, as agent:focus-session does.
        currentChat = call.session
        pane?.select(call.session)
        focused.push(call)
        appWindow?.show()

        return Promise.resolve({ content: [{ type: 'text', text: call.dockTab }] })
      },
      closeDockTab: (call: { dockTab: string }, options?: CloseDockTabOptions) => {
        if (closeDockTabOverride) return closeDockTabOverride(call, options)
        if (
          options?.closeRequestId !== undefined &&
          !confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId)
        ) {
          return Promise.resolve({ isError: true, content: [{ type: 'text', text: 'denied' }] })
        }
        closedDockTabs.push(call)
        dockTabs.get(call.dockTab)?.destroy()

        return Promise.resolve({ content: [] })
      },
    },
  })
  mock.module('./download-notice.ts', { namedExports: { showDownloadNotice: () => {} } })
  mock.module('../../agent/http.ts', {
    namedExports: {
      callJson: (_method: string, route: string, body: unknown) => {
        handBacks.push({ route, body })

        return Promise.resolve({ ok: true })
      },
      teamQuery: (team?: string) => (team ? `?teamId=${team}` : ''),
    },
  })
  const { bindProfiles } = await import('../../mexerica/browser-profiles/bridge.ts')

  bindProfiles({
    agent: async () => ({
      browser: browserSession as never,
      profile: { id: 'test', kind: 'temporary', name: 'Test' },
      active: () => true,
    }),
    approve: async () => true,
  })
  ;({
    runBrowserCall,
    opensHiddenPopups,
    sweepIdleBrowserTabs,
    stopIdleBrowserReaper,
    resumeIdleBrowserReaper,
    isIdleBrowserReaperRunning,
    isIdleBrowserReaperStopped,
    TEARDOWN_DESTROY_ESCALATION_MS: teardownDestroyEscalationMs,
    TEARDOWN_FALLBACK_TIMEOUT_MS: teardownFallbackTimeoutMs,
  } = await import('./browser-tabs.ts'))
  appWindow = new Window({})
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function textOf(result: Awaited<ReturnType<typeof RunBrowserCall>>): string {
  const [part] = result.content as { text: string }[]

  return part?.text ?? ''
}

/** The dock tab holding `page`. */
const dockTabOf = (page: Page) => [...dockTabs].find(([, p]) => p === page)?.[0] ?? ''

/** What the renderer tells the main process as the person comes to an agent's tab or leaves it. */
const onScreen = (page: Page, shown: boolean) =>
  ipc.get('browser:agentTabOnScreen')?.({}, dockTabOf(page), shown)

/** A tab `session` opened through `open`, loaded and idle, with its dock tab. */
async function opened(
  session = 's1',
  url = 'https://example.com/start',
  binding?: { botId?: string; turn: string; operationId: string },
) {
  const result = runBrowserCall({ action: 'open', team: 't1', session, url, ...binding })

  await tick()
  const page = [...dockTabs.values()].at(-1)

  assert.ok(page)
  page.finish()
  await result

  return { page, dockTab: dockTabOf(page) }
}

/** The tab ids `session` lists. */
const listed = (session: string) =>
  runBrowserCall({ action: 'tabs', team: 't1', session }).then((result) =>
    (JSON.parse(textOf(result)) as { tab: number }[]).map((tab) => tab.tab),
  )

test('open loads the page in a dock tab of the window last focused, and opens no window of its own', async () => {
  const windowCount = windows.length
  let done = false
  const result = runBrowserCall({
    action: 'open',
    team: 't1',
    session: 's1',
    url: 'https://example.com',
  })

  void result.then(() => {
    done = true
  })
  await tick()
  const page = [...dockTabs.values()].at(-1)

  assert.ok(page)
  assert.equal(opens.at(-1)?.window, appWindow)
  assert.deepEqual(opens.at(-1)?.args.slice(0, 3), ['s1', 't1', 'https://example.com'])
  assert.equal(typeof opens.at(-1)?.args[3], 'string')
  assert.equal(page.session, browserSession)
  assert.equal(windows.length, windowCount)
  assert.equal(done, false, 'the page is still loading')
  page.finish()
  assert.equal((JSON.parse(textOf(await result)) as { tab: number }).tab, page.id)
})

test('when the target window is gone, open reports that it could not open the tab', async () => {
  const previous = appWindow
  const gone = new Window({})

  gone.destroy()
  appWindow = gone
  try {
    const result = await runBrowserCall({
      action: 'open',
      team: 't1',
      session: 'gone',
      url: 'https://example.test',
    })

    assert.equal(textOf(result), 'Could not open the browser tab in Desktop.')
  } finally {
    appWindow = previous
  }
})

test('with no app window open, show raises the hidden window and replaces its restored conversation', async () => {
  const last = appWindow

  appWindow = null
  try {
    const { page, dockTab } = await opened('no-window-1')
    // The mocked createWindow sets it; TypeScript cannot see that through the await.
    const made = appWindow as Window | null

    assert.ok(made)
    assert.equal(opens.at(-1)?.window, made)
    assert.equal(made.visible, false)
    await runBrowserCall({ action: 'show', team: 't1', session: 'no-window-1', tab: page.id })
    assert.equal(made.visible, true)
    assert.ok(made.webContents.sent.some(([channel]) => channel === 'browser:changed'))
    assert.deepEqual(
      made.webContents.sent.filter(([channel]) => channel !== 'browser:changed'),
      [['agent:focus-session', { sessionId: 'no-window-1', teamId: 't1', dockTab }]],
    )
  } finally {
    appWindow = last
  }
})

test('a conversation sees and drives only the tabs it opened', async () => {
  const mine = await opened('own-a', 'https://example.com/mine')
  const theirs = await opened('own-b', 'https://example.com/theirs')

  assert.deepEqual(await listed('own-a'), [mine.page.id])
  assert.deepEqual(await listed('own-b'), [theirs.page.id])
  const result = await runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 'own-a',
    tab: theirs.page.id,
    script: '1',
  })

  assert.equal(result.isError, true)
})

test('a call without a conversation is refused before it touches any tab', async () => {
  const { page } = await opened()
  const call = { action: 'eval', team: 't1', tab: page.id, script: '1' } as unknown as BrowserCall

  assert.equal((await runBrowserCall(call)).isError, true)
})

test('show brings the dock tab on screen and opens no new window', async () => {
  const { page, dockTab } = await opened('show-1')
  const windowCount = windows.length

  await runBrowserCall({ action: 'show', team: 't1', session: 'show-1', tab: page.id })
  assert.equal(windows.length, windowCount)
  assert.deepEqual(focused.at(-1), ['show-1', dockTab])
})

test('a delayed show leaves the current conversation in front', async () => {
  const { page, dockTab } = await opened('background-chat')
  const popup = new Window({ show: false })

  page.emit('did-create-window', popup)
  currentChat = 'other'

  const result = await runBrowserCall({
    action: 'show',
    team: 't1',
    session: 'background-chat',
    tab: page.id,
  })

  assert.equal(currentChat, 'other')
  assert.equal(popup.visible, false)
  assert.deepEqual(focused.at(-1), ['background-chat', dockTab])
  assert.match(JSON.stringify(result.content), /viewing another conversation/)
})

test('a tab shown in the background hands the browser back once the person has been to it', async () => {
  const { page } = await opened('background-chat')

  handBacks.length = 0
  await runBrowserCall({ action: 'show', team: 't1', session: 'background-chat', tab: page.id })
  assert.deepEqual(handBacks, [])
  onScreen(page, true)
  assert.deepEqual(handBacks, [])
  onScreen(page, false)
  assert.deepEqual(handBacks, [
    {
      route: '/agent/conversations/background-chat/browser/hand-back?teamId=t1',
      body: { tab: page.id },
    },
  ])
})

test("the phone's focus still brings the tab's conversation in front", async () => {
  const { dockTab } = await opened('phone-focus-1')

  currentChat = 'other'
  await runBrowserCall({ action: 'focus', team: 't1', session: 'phone-focus-1', dockTab })
  assert.equal(currentChat, 'phone-focus-1')
  assert.deepEqual(focused.at(-1), {
    action: 'focus',
    team: 't1',
    session: 'phone-focus-1',
    dockTab,
  })
})

for (const path of [[], ['B'], ['B', 'C']]) {
  test(`a delayed agent show stays in A after ${['A', ...path].join(' → ')}`, async () => {
    const fixture = new URL('../../../src/app/workspace/agentDock.fixture.ts', import.meta.url)
    const { agentDockFixture } = (await import(fixture.href)) as {
      agentDockFixture: (session: string, team: string, tab: string) => TestPane
    }
    const { page, dockTab } = await opened('A')

    pane = agentDockFixture('A', 't1', dockTab)
    try {
      const pending = Promise.resolve().then(() =>
        runBrowserCall({ action: 'show', team: 't1', session: 'A', tab: page.id }),
      )

      for (const id of path) pane.select(id)
      const original = pane.state()

      await pending
      const after = pane.state()

      assert.equal(after.sessionId, path.at(-1) ?? 'A')
      assert.equal(after.buckets.A?.dockOpen, true)
      assert.equal(after.buckets.A?.activeTabId, dockTab)
      for (const id of path) assert.equal(after.buckets[id], original.buckets[id])
      assert.equal(pane.show('B', dockTab), null)
    } finally {
      pane.dispose()
      pane = undefined
    }
  })
}

test("a Bot answering a chat opens, shows and closes its tab in that chat's dock, and hands back to itself", async () => {
  const result = runBrowserCall({
    action: 'open',
    team: 't1',
    session: 'bot-1',
    dock: 'bot-chat-1',
    url: 'https://example.com/sign-in',
  })

  await tick()
  const page = [...dockTabs.values()].at(-1)

  assert.ok(page)
  page.finish()
  await result
  const dockTab = dockTabOf(page)

  assert.deepEqual(opens.at(-1)?.args.slice(0, 3), [
    'bot-chat-1',
    't1',
    'https://example.com/sign-in',
  ])
  // The Bot still lists and drives the tab as its own; the chat does not.
  assert.deepEqual(await listed('bot-1'), [page.id])
  assert.deepEqual(await listed('bot-chat-1'), [])
  await runBrowserCall({ action: 'show', team: 't1', session: 'bot-1', tab: page.id })
  assert.deepEqual(focused.at(-1), ['bot-chat-1', dockTab])
  handBacks.length = 0
  onScreen(page, true)
  onScreen(page, false)
  assert.deepEqual(handBacks, [
    { route: '/agent/conversations/bot-1/browser/hand-back?teamId=t1', body: { tab: page.id } },
  ])
  await runBrowserCall({ action: 'close', team: 't1', session: 'bot-1', tab: page.id })
  assert.deepEqual(closedDockTabs.at(-1), {
    action: 'close',
    session: 'bot-chat-1',
    team: 't1',
    dockTab,
  })
})

test('leaving or closing a shown tab hands the browser back once; leaving an unshown one never', async () => {
  const left = await opened('hand-back-1')
  const closed = await opened('hand-back-2')

  handBacks.length = 0
  // The person may look at the agent's tab before it asks them to; that is no hand-back.
  onScreen(left.page, true)
  onScreen(left.page, false)
  assert.deepEqual(handBacks, [])
  for (const { page } of [left, closed]) {
    await runBrowserCall({ action: 'show', team: 't1', session: 'hand-back-1', tab: page.id })
    await runBrowserCall({ action: 'show', team: 't1', session: 'hand-back-2', tab: page.id })
  }
  onScreen(left.page, true)
  onScreen(left.page, false)
  onScreen(left.page, true)
  onScreen(left.page, false)
  // Closing the dock tab takes its pane off screen, then ends its page.
  onScreen(closed.page, true)
  onScreen(closed.page, false)
  closed.page.destroy()
  assert.deepEqual(handBacks, [
    {
      route: '/agent/conversations/hand-back-1/browser/hand-back?teamId=t1',
      body: { tab: left.page.id },
    },
    {
      route: '/agent/conversations/hand-back-2/browser/hand-back?teamId=t1',
      body: { tab: closed.page.id },
    },
  ])
})

test('a shown tab whose window closes or hides hands the browser back', async () => {
  const handBacksOf = (session: string) =>
    handBacks.filter(({ route }) => route.includes(`/${session}/`)).length
  const gone = await opened('window-gone-1')

  await runBrowserCall({ action: 'show', team: 't1', session: 'window-gone-1', tab: gone.page.id })
  onScreen(gone.page, true)
  // Closing one of several windows ends its dock pages; the renderer never reports leaving them.
  gone.page.destroy()
  assert.equal(handBacksOf('window-gone-1'), 1)

  const hidden = await opened('window-hidden-1')

  await runBrowserCall({
    action: 'show',
    team: 't1',
    session: 'window-hidden-1',
    tab: hidden.page.id,
  })
  onScreen(hidden.page, true)
  // Closing the last window on a Mac hides it, with the tab still active in its dock.
  appWindow?.hide()
  try {
    assert.equal(handBacksOf('window-hidden-1'), 1)
    assert.equal(opensHiddenPopups(hidden.page as never), true)
  } finally {
    appWindow?.show()
  }
  assert.equal(opensHiddenPopups(hidden.page as never), false)
  appWindow?.hide()
  appWindow?.show()
  assert.equal(handBacksOf('window-hidden-1'), 1)
})

test("the agent's own close ends its dock tab and hands nothing back", async () => {
  const { page, dockTab } = await opened('close-1')

  await runBrowserCall({ action: 'show', team: 't1', session: 'close-1', tab: page.id })
  onScreen(page, true)
  handBacks.length = 0
  await runBrowserCall({ action: 'close', team: 't1', session: 'close-1', tab: page.id })
  onScreen(page, false)
  assert.deepEqual(closedDockTabs.at(-1), {
    action: 'close',
    session: 'close-1',
    team: 't1',
    dockTab,
  })
  assert.deepEqual(handBacks, [])
  assert.deepEqual(await listed('close-1'), [])
})

test("an agent tab's popups open hidden only while the person is not looking at the tab", async () => {
  const { page } = await opened('popup-place-1')

  assert.equal(opensHiddenPopups(page as never), true)
  onScreen(page, true)
  assert.equal(opensHiddenPopups(page as never), false)
  onScreen(page, false)
  assert.equal(opensHiddenPopups(page as never), true)
  // The user's own dock tabs are not the agent's to hide.
  assert.equal(opensHiddenPopups(new Page(browserSession) as never), false)
})

test("a hidden tab's popup is the conversation's tab too: unseen, driven, and shown with its tab", async () => {
  const { page } = await opened('popup-1')
  // webview-guard.ts opens a hidden tab's popup hidden and transparent.
  const popup = new Window({ show: false, opacity: 0, webPreferences: { session: browserSession } })

  page.emit('did-create-window', popup)
  assert.deepEqual(await listed('popup-1'), [page.id, popup.webContents.id])
  // Its first paint stays unseen too, so the agent can capture and drive the sign-in page.
  popup.emit('ready-to-show')
  assert.deepEqual([popup.visible, popup.opacity], [false, 1])
  popup.webContents.script = Promise.resolve('signed in')
  const result = await runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 'popup-1',
    tab: popup.webContents.id,
    script: 'document.title',
  })

  assert.equal(textOf(result), 'signed in')
  // Showing the tab brings the popup it opened on screen with it, and any popup that one opened.
  const nested = new Window({
    show: false,
    opacity: 0,
    webPreferences: { session: browserSession },
  })

  popup.webContents.emit('did-create-window', nested)
  await runBrowserCall({ action: 'show', team: 't1', session: 'popup-1', tab: page.id })
  assert.deepEqual([popup.visible, nested.visible], [true, true])
  nested.destroy()
  // A sign-in popup closes itself when done; its opener waits for that.
  popup.close()
  assert.deepEqual(await listed('popup-1'), [page.id])
})

test('a screenshot lets the hidden page and its window paint freely only while it is captured', async () => {
  const { page } = await opened('shot-1')
  const result = await runBrowserCall({
    action: 'screenshot',
    team: 't1',
    session: 'shot-1',
    tab: page.id,
  })

  assert.equal(result.isError, undefined)
  // A hidden or covered window throttles the pages in it too, and they stop painting (#5664).
  assert.deepEqual([page.throttledAtCapture, page.hostThrottledAtCapture], [false, false])
  assert.deepEqual([page.throttled, page.hostWebContents?.throttled], [true, true])
})

test('a screenshot shows the page on white where it paints nothing, as a browser does', async () => {
  const { page } = await opened('shot-2')
  const result = await runBrowserCall({
    action: 'screenshot',
    team: 't1',
    session: 'shot-2',
    tab: page.id,
  })
  const [image] = result.content as { data: string }[]

  // A dock tab's webview is see-through there, which a JPEG would turn black.
  assert.deepEqual(
    [...Buffer.from(image?.data ?? '', 'base64')],
    [255, 255, 255, 255, 127, 127, 255, 255],
  )
})

test('eval settles when its script navigates the tab to a new document', async () => {
  const { page } = await opened()
  const result = runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 's1',
    tab: page.id,
    script: 'click()',
  })

  await tick()
  page.emit('did-navigate', {}, 'https://example.com/edit')
  // The stream turns a rejected call into an error result for the agent.
  await assert.rejects(result, /navigated to https:\/\/example\.com\/edit/)
})

test('eval still answers when its click starts a download instead of a new page (#3299)', async () => {
  const { page } = await opened()
  let answer = (_value: unknown) => {}

  page.script = new Promise((resolve) => {
    answer = resolve
  })
  const result = runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 's1',
    tab: page.id,
    script: 'clickDownloadLink()',
  })

  await tick()
  // Chromium starts a navigation for the link, then turns it into a download: no commit.
  page.emit('did-start-navigation', {
    url: 'https://example.com/file',
    isMainFrame: true,
    isSameDocument: false,
  })
  answer('clicked')
  assert.equal(textOf(await result), 'clicked')
})

test('eval keeps waiting through a client-side route change', async () => {
  const { page } = await opened()

  page.script = new Promise((resolve) => setTimeout(resolve, 10, 'edit page'))
  const result = runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 's1',
    tab: page.id,
    script: 'route()',
  })

  page.emit('did-start-navigation', {
    url: 'https://example.com/edit',
    isMainFrame: true,
    isSameDocument: true,
  })
  assert.equal(textOf(await result), 'edit page')
})

test('eval fails after the call timeout when the page never answers', async (t) => {
  const { page } = await opened()

  t.mock.timers.enable({ apis: ['setTimeout'] })
  const result = runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 's1',
    tab: page.id,
    script: 'hang()',
  })

  t.mock.timers.tick(30_000)
  await assert.rejects(result, /did not finish within 30s/)
})

test('a recording tab that is destroyed lets its recording and debugger go at once (MEP-804)', async () => {
  const { page } = await opened('record-gone')

  await runBrowserCall({ action: 'record_start', team: 't1', session: 'record-gone', tab: page.id })
  assert.equal(page.debugger.attached, true)
  assert.equal(page.debugger.listenerCount('message'), 1)
  page.destroy()
  assert.equal(page.debugger.attached, false)
  assert.equal(page.debugger.listenerCount('message'), 0)
})

test('idle agent tabs and hidden popups close after TTL without touching user tabs (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const agent = await opened('idle-close-1')
  const popup = new Window({ show: false, opacity: 0, webPreferences: { session: browserSession } })

  agent.page.emit('did-create-window', popup)
  // A user's own dock page is never tracked by browser-tabs.ts and stays untouched.
  const userPage = new Page(browserSession, appWindow?.webContents ?? null)

  dockTabs.set('user-dock-1', userPage)
  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS - 1)
  await sweepIdleBrowserTabs()
  assert.deepEqual(await listed('idle-close-1'), [agent.page.id, popup.webContents.id])

  // listed('idle-close-1') refreshed activity; advance a full TTL from then.
  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
  await sweepIdleBrowserTabs()
  assert.equal(agent.page.destroyed, true)
  assert.equal(popup.destroyed, true)
  assert.equal(userPage.destroyed, false)
  assert.deepEqual(await listed('idle-close-1'), [])
})

test('onScreen and awaited tabs and their popups are never closed while protected (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const visible = await opened('idle-screen-1')
  const waiting = await opened('idle-await-1')
  const visiblePopup = new Window({
    show: false,
    opacity: 0,
    webPreferences: { session: browserSession },
  })
  const awaitedPopup = new Window({
    show: false,
    opacity: 0,
    webPreferences: { session: browserSession },
  })

  visible.page.emit('did-create-window', visiblePopup)
  waiting.page.emit('did-create-window', awaitedPopup)
  onScreen(visible.page, true)
  await runBrowserCall({
    action: 'show',
    team: 't1',
    session: 'idle-await-1',
    tab: waiting.page.id,
  })

  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS * 2)
  await sweepIdleBrowserTabs()
  assert.equal(visible.page.destroyed, false)
  assert.equal(visiblePopup.destroyed, false)
  assert.equal(waiting.page.destroyed, false)
  assert.equal(awaitedPopup.destroyed, false)

  // Leaving onScreen refreshes activity so the tab gets a full fresh TTL before closing.
  onScreen(visible.page, false)
  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS - 1_000)
  await sweepIdleBrowserTabs()
  assert.equal(visible.page.destroyed, false)
  t.mock.timers.tick(1_000)
  await sweepIdleBrowserTabs()
  assert.equal(visible.page.destroyed, true)
  assert.equal(waiting.page.destroyed, false)

  // Clean up awaited tab after the check.
  await runBrowserCall({
    action: 'close',
    team: 't1',
    session: 'idle-await-1',
    tab: waiting.page.id,
  })
})

test('navigate, eval, show, and tabs refresh last activity for idle reaping (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const navTab = await opened('idle-nav-1')
  const evalTab = await opened('idle-eval-1')
  const showTab = await opened('idle-show-1')
  const listTab = await opened('idle-list-1')
  const staleTab = await opened('idle-stale-1')

  // Advance 10 minutes, then touch each active tab via its action.
  t.mock.timers.tick(10 * 60_000)
  navTab.page.loadURL = (url: string) => {
    navTab.page.url = url

    return Promise.resolve()
  }
  await runBrowserCall({
    action: 'navigate',
    team: 't1',
    session: 'idle-nav-1',
    tab: navTab.page.id,
    url: 'https://example.com/next',
  })

  evalTab.page.script = Promise.resolve('ok')
  await runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 'idle-eval-1',
    tab: evalTab.page.id,
    script: '1',
  })

  await runBrowserCall({ action: 'show', team: 't1', session: 'idle-show-1', tab: showTab.page.id })
  // Leaving the tab clears awaited while keeping the fresh timestamp from show/leave.
  onScreen(showTab.page, true)
  onScreen(showTab.page, false)

  await runBrowserCall({ action: 'tabs', team: 't1', session: 'idle-list-1' })

  // At t = 16 min, staleTab (last touched at t = 0) is closed; the four active tabs stay open.
  t.mock.timers.tick(6 * 60_000)
  await sweepIdleBrowserTabs()
  assert.equal(staleTab.page.destroyed, true)
  assert.equal(navTab.page.destroyed, false)
  assert.equal(evalTab.page.destroyed, false)
  assert.equal(showTab.page.destroyed, false)
  assert.equal(listTab.page.destroyed, false)

  // At t = 25 min (15 min after the t = 10m touches), the four tabs become idle and close.
  t.mock.timers.tick(9 * 60_000)
  await sweepIdleBrowserTabs()
  assert.equal(navTab.page.destroyed, true)
  assert.equal(evalTab.page.destroyed, true)
  assert.equal(showTab.page.destroyed, true)
  assert.equal(listTab.page.destroyed, true)
})

test('agent tabs attach tracker blocking once on browserSession without affecting user tabs (MEP-909)', async () => {
  const { page } = await opened('adblock-1')

  await opened('adblock-2')
  assert.equal(beforeRequestListeners.length, 1)
  const [listener] = beforeRequestListeners

  assert.ok(listener)
  let response: { cancel?: boolean } = {}

  listener(
    { url: 'https://ad.doubleclick.net/pixel.gif', webContentsId: page.id, resourceType: 'image' },
    (res) => {
      response = res
    },
  )
  assert.deepEqual(response, { cancel: true })

  listener(
    {
      url: 'https://accounts.google.com/o/oauth2/auth',
      webContentsId: page.id,
      resourceType: 'xhr',
    },
    (res) => {
      response = res
    },
  )
  assert.deepEqual(response, {})

  // Non-agent user tab sharing browserSession is never blocked.
  listener(
    { url: 'https://ad.doubleclick.net/pixel.gif', webContentsId: 999_999, resourceType: 'image' },
    (res) => {
      response = res
    },
  )
  assert.deepEqual(response, {})
})

test('tracking a Bot tab keeps it muted if the guest did not apply its audio preference', async () => {
  const { page } = await opened('browser-audio-fallback')

  assert.equal(page.audioMuted, true)
})

test('tracker blocking activates on web-contents-created before loadURL and isolates same-URL user tabs (MEP-909)', async () => {
  let trackerBeforeLoad: { cancel?: boolean } = {}
  let fbSdkBeforeLoad: { cancel?: boolean } = {}
  let fbOauthBeforeLoad: { cancel?: boolean } = {}
  let fbTrBeforeLoad: { cancel?: boolean } = {}
  let userTabTracker: { cancel?: boolean } = {}

  askHook = (window, url, page, token) => {
    const userPage = new Page(browserSession, window.webContents)

    // Concurrent normal user tab on the exact same URL carries no mexericaAgentTab token.
    window.webContents.emit(
      'will-attach-webview',
      {},
      {},
      {
        partition: 'persist:browser',
        src: url,
        webpreferences: 'sandbox=yes,contextIsolation=yes',
      },
    )
    app.emit('web-contents-created', {}, userPage)
    window.webContents.emit('did-attach-webview', {}, userPage)

    // Agent tab carries its exact mexericaAgentTab token and attaches synchronously on web-contents-created BEFORE loadURL/did-attach-webview.
    window.webContents.emit(
      'will-attach-webview',
      {},
      {},
      {
        partition: 'persist:browser',
        src: url,
        webpreferences: `sandbox=yes,contextIsolation=yes,mexericaAgentTab=${token}`,
      },
    )
    app.emit('web-contents-created', {}, page)
    const [listener] = beforeRequestListeners

    assert.ok(listener)
    // Simulate <head> subresources firing during initial loadURL BEFORE did-attach-webview and dom-ready.
    listener(
      {
        url: 'https://www.googletagmanager.com/gtag/js',
        webContentsId: page.id,
        resourceType: 'script',
      },
      (res) => {
        trackerBeforeLoad = res
      },
    )
    listener(
      {
        url: 'https://connect.facebook.net/en_US/sdk.js',
        webContentsId: page.id,
        resourceType: 'script',
      },
      (res) => {
        fbSdkBeforeLoad = res
      },
    )
    listener(
      {
        url: 'https://www.facebook.com/dialog/oauth?client_id=1',
        webContentsId: page.id,
        resourceType: 'xhr',
      },
      (res) => {
        fbOauthBeforeLoad = res
      },
    )
    listener(
      {
        url: 'https://www.facebook.com/tr?id=123&ev=PageView',
        webContentsId: page.id,
        resourceType: 'image',
      },
      (res) => {
        fbTrBeforeLoad = res
      },
    )
    listener(
      {
        url: 'https://www.googletagmanager.com/gtag/js',
        webContentsId: userPage.id,
        resourceType: 'script',
      },
      (res) => {
        userTabTracker = res
      },
    )
  }
  try {
    await opened('pre-dom-ready-1', 'https://news.example.com/article')
  } finally {
    askHook = null
  }
  assert.deepEqual(trackerBeforeLoad, { cancel: true })
  assert.deepEqual(fbSdkBeforeLoad, {})
  assert.deepEqual(fbOauthBeforeLoad, {})
  assert.deepEqual(fbTrBeforeLoad, { cancel: true })
  assert.deepEqual(userTabTracker, {})
})

test('in-flight eval and active recordings protect a tab from idle reaping and refresh TTL on finish (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const evalTab = await opened('idle-inflight-1')
  const recTab = await opened('idle-recording-1')

  let finishEval = (_value: unknown) => {}

  evalTab.page.script = new Promise((resolve) => {
    finishEval = resolve
  })
  const pendingEval = runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 'idle-inflight-1',
    tab: evalTab.page.id,
    script: 'slow()',
  })

  await runBrowserCall({
    action: 'record_start',
    team: 't1',
    session: 'idle-recording-1',
    tab: recTab.page.id,
  })

  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS * 2)
  await sweepIdleBrowserTabs()
  assert.equal(evalTab.page.destroyed, false)
  assert.equal(recTab.page.destroyed, false)

  // Finishing eval refreshes activity so it stays open for a fresh TTL.
  finishEval('done')
  await pendingEval
  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS - 1_000)
  await sweepIdleBrowserTabs()
  assert.equal(evalTab.page.destroyed, false)
  t.mock.timers.tick(1_000)
  await sweepIdleBrowserTabs()
  assert.equal(evalTab.page.destroyed, true)
  assert.equal(recTab.page.destroyed, false)

  recTab.page.destroy()
})

test('idle opener is protected while any child popup is visible or recently active (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const opener = await opened('idle-tree-1')
  const popup = new Window({ show: false, opacity: 0, webPreferences: { session: browserSession } })

  opener.page.emit('did-create-window', popup)
  popup.show()

  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS * 2)
  await sweepIdleBrowserTabs()
  assert.equal(opener.page.destroyed, false)
  assert.equal(popup.destroyed, false)

  // Hiding the popup but keeping it recent still protects the opener until the popup also ages out.
  popup.hide()
  popup.webContents.script = Promise.resolve('active')
  await runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 'idle-tree-1',
    tab: popup.webContents.id,
    script: '1',
  })
  t.mock.timers.tick(DEFAULT_IDLE_TTL_MS - 1_000)
  await sweepIdleBrowserTabs()
  assert.equal(opener.page.destroyed, false)
  assert.equal(popup.destroyed, false)

  t.mock.timers.tick(1_000)
  await sweepIdleBrowserTabs()
  assert.equal(opener.page.destroyed, true)
  assert.equal(popup.destroyed, true)
})

test('failed closeDockTab keeps the tab tracked for retry and idle close passes onlyIfHidden (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const { page, dockTab } = await opened('idle-retry-1')
  const seenOnlyIfHidden: (boolean | undefined)[] = []
  let failClose = true

  closeDockTabOverride = (call, options) => {
    if (call.dockTab !== dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return Promise.resolve({ content: [] })
    }
    seenOnlyIfHidden.push(options?.onlyIfHidden)
    if (failClose) {
      return Promise.resolve({ isError: true, content: [{ type: 'text', text: 'visible' }] })
    }
    closedDockTabs.push(call)
    dockTabs.get(call.dockTab)?.destroy()

    return Promise.resolve({ content: [] })
  }
  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    await sweepIdleBrowserTabs()
    assert.deepEqual(seenOnlyIfHidden, [true])
    assert.equal(page.destroyed, false)
    assert.deepEqual(await listed('idle-retry-1'), [page.id])

    // Advance a full TTL after listed() and allow closeDockTab to succeed on retry.
    failClose = false
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    await sweepIdleBrowserTabs()
    assert.equal(page.destroyed, true)
    assert.deepEqual(await listed('idle-retry-1'), [])
  } finally {
    closeDockTabOverride = null
  }
})

test('reverse-order race: eval and focus cancel and serialize with a pending idle close (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const evalTarget = await opened('race-eval-1')
  const focusTarget = await opened('race-focus-1')
  const seenSignals = new Map<string, AbortSignal | undefined>()
  const resolvers = new Map<string, () => void>()

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== evalTarget.dockTab && call.dockTab !== focusTarget.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    seenSignals.set(call.dockTab, options?.signal)
    await new Promise<void>((resolve) => {
      resolvers.set(call.dockTab, resolve)
    })
    if (options?.signal?.aborted || (options?.canClose && !options.canClose())) {
      return { isError: true, content: [{ type: 'text', text: 'cancelled' }] }
    }
    dockTabs.get(call.dockTab)?.destroy()

    return { content: [] }
  }
  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    const pendingSweep = sweepIdleBrowserTabs()

    await tick()
    assert.equal(seenSignals.get(evalTarget.dockTab)?.aborted, false)

    // Reverse order: eval arrives while closeDockTab is pending for evalTarget.
    let evalStarted = false

    evalTarget.page.executeJavaScript = () => {
      evalStarted = true

      return Promise.resolve('ran-safely')
    }
    const evalPromise = runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'race-eval-1',
      tab: evalTarget.page.id,
      script: '1',
    })

    await tick()
    // Pending close was cancelled immediately and eval waits for the close lock before running.
    assert.equal(seenSignals.get(evalTarget.dockTab)?.aborted, true)
    assert.equal(evalStarted, false)
    resolvers.get(evalTarget.dockTab)?.()
    const evalResult = await evalPromise

    assert.equal(evalStarted, true)
    assert.equal(textOf(evalResult), 'ran-safely')
    assert.equal(evalTarget.page.destroyed, false)

    // Now the sweep reaches focusTarget; focus arrives while closeDockTab is pending.
    await tick()
    const focusPromise = runBrowserCall({
      action: 'focus',
      team: 't1',
      session: 'race-focus-1',
      dockTab: focusTarget.dockTab,
    })

    await tick()
    assert.equal(seenSignals.get(focusTarget.dockTab)?.aborted, true)
    resolvers.get(focusTarget.dockTab)?.()
    const focusResult = await focusPromise

    assert.equal(focusResult.isError, undefined)
    assert.equal(focusTarget.page.destroyed, false)
    await pendingSweep
  } finally {
    closeDockTabOverride = null
    evalTarget.page.destroy()
    focusTarget.page.destroy()
  }
})

test('a popup opening after dispatch to renderer is protected by confirmIdleTabClose IPC (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const opener = await opened('race-popup-1')
  let requestId: string | undefined
  let releaseRenderer!: () => void
  const rendererGate = new Promise<void>((resolve) => {
    releaseRenderer = resolve
  })

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== opener.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    requestId = options?.closeRequestId
    await rendererGate
    // Real renderer contract: even though opener is hidden, renderer MUST confirm via IPC before closing.
    const confirmed = requestId !== undefined && confirmIdleTabCloseIpc(call.dockTab, requestId)

    if (!confirmed) {
      return { isError: true, content: [{ type: 'text', text: 'revoked' }] }
    }
    opener.page.destroy()

    return { content: [] }
  }
  const popup = new Window({ show: true, opacity: 1, webPreferences: { session: browserSession } })

  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    const pendingSweep = sweepIdleBrowserTabs()

    await tick()
    assert.ok(requestId)

    // Visible popup opens AFTER close was dispatched to renderer, BEFORE renderer calls confirmIdleTabClose.
    opener.page.emit('did-create-window', popup)
    releaseRenderer()
    assert.equal(await pendingSweep, 0)
    assert.equal(opener.page.destroyed, false)
    assert.equal(popup.destroyed, false)
  } finally {
    closeDockTabOverride = null
    popup.destroy()
    opener.page.destroy()
  }
})

test('timed-out closeDockTab revokes lease so delayed renderer execution cannot close during eval or focus (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const target = await opened('race-timeout-1')
  let capturedRequestId: string | undefined

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== target.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    capturedRequestId = options?.closeRequestId
    // Simulate dock-mirror ask() timing out after 5s before the renderer runs executeJavaScript.
    assert.equal(options?.onTimeout?.(), true)

    return { isError: true, content: [{ type: 'text', text: 'timeout' }] }
  }
  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 0)
    assert.ok(capturedRequestId)

    // eval starts after the timed-out close released, then the delayed renderer script finally runs.
    let finishEval!: (value: unknown) => void

    target.page.script = new Promise((resolve) => {
      finishEval = resolve
    })
    const pendingEval = runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'race-timeout-1',
      tab: target.page.id,
      script: '1',
    })

    await tick()
    assert.equal(confirmIdleTabCloseIpc(target.dockTab, capturedRequestId), false)
    assert.equal(target.page.destroyed, false)
    finishEval('alive')
    assert.equal(textOf(await pendingEval), 'alive')
  } finally {
    closeDockTabOverride = null
    target.page.destroy()
  }
})

test('will-quit after dispatch to renderer revokes lease before confirmIdleTabClose IPC (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const target = await opened('race-quit-1')
  let requestId: string | undefined
  let releaseRenderer!: () => void
  const rendererGate = new Promise<void>((resolve) => {
    releaseRenderer = resolve
  })

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== target.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    requestId = options?.closeRequestId
    await rendererGate
    if (requestId === undefined || !confirmIdleTabCloseIpc(call.dockTab, requestId)) {
      return { isError: true, content: [{ type: 'text', text: 'stopped' }] }
    }
    target.page.destroy()

    return { content: [] }
  }
  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    const pendingSweep = sweepIdleBrowserTabs()

    await tick()
    assert.ok(requestId)
    app.emit('will-quit')
    releaseRenderer()
    assert.equal(await pendingSweep, 0)
    assert.equal(target.page.destroyed, false)
  } finally {
    closeDockTabOverride = null
    resumeIdleBrowserReaper()
    target.page.destroy()
  }
})

test('will-quit keeps reaper stopped through touch and finishing eval until explicit resume (MEP-909)', async () => {
  const { page } = await opened('quit-lifecycle-1')
  let finishEval!: (value: unknown) => void

  page.script = new Promise((resolve) => {
    finishEval = resolve
  })
  const pendingEval = runBrowserCall({
    action: 'eval',
    team: 't1',
    session: 'quit-lifecycle-1',
    tab: page.id,
    script: '1',
  })

  await tick()
  assert.equal(isIdleBrowserReaperRunning(), true)
  app.emit('before-quit')
  assert.equal(isIdleBrowserReaperRunning(), true)
  app.emit('will-quit')
  assert.equal(isIdleBrowserReaperStopped(), true)
  assert.equal(isIdleBrowserReaperRunning(), false)

  // Finishing an in-flight eval and touching via tabs after will-quit must NOT rearm the timer.
  finishEval('done')
  await pendingEval
  await runBrowserCall({ action: 'tabs', team: 't1', session: 'quit-lifecycle-1' })
  assert.equal(isIdleBrowserReaperRunning(), false)
  assert.equal(isIdleBrowserReaperStopped(), true)

  // Explicit runtime resume restarts the timer cleanly.
  resumeIdleBrowserReaper()
  assert.equal(isIdleBrowserReaperStopped(), false)
  assert.equal(isIdleBrowserReaperRunning(), true)

  page.destroy()
})

test('browser:confirmIdleTabClose rejects confirmations from another window or subframe (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const target = await opened('ipc-sender-check-1')
  const otherWindow = new Window({ show: true })
  let requestId: string | undefined
  let releaseRenderer!: () => void
  const rendererGate = new Promise<void>((resolve) => {
    releaseRenderer = resolve
  })

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== target.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    requestId = options?.closeRequestId
    await rendererGate
    if (requestId === undefined || !confirmIdleTabCloseIpc(call.dockTab, requestId)) {
      return { isError: true, content: [{ type: 'text', text: 'denied' }] }
    }
    target.page.destroy()

    return { content: [] }
  }
  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    const pendingSweep = sweepIdleBrowserTabs()

    await tick()
    assert.ok(requestId)
    // Wrong window with identical { tabId, requestId } is rejected.
    assert.equal(
      confirmIdleTabCloseIpc(
        target.dockTab,
        requestId,
        otherWindow.webContents,
        otherWindow.webContents.mainFrame,
      ),
      false,
    )
    // Subframe inside the target window is also rejected.
    assert.equal(
      confirmIdleTabCloseIpc(target.dockTab, requestId, appWindow?.webContents, {
        frameId: 999_999,
      }),
      false,
    )
    assert.equal(target.page.destroyed, false)

    // Legitimate target window's mainFrame still commits and closes cleanly.
    releaseRenderer()
    assert.equal(await pendingSweep, 1)
    assert.equal(target.page.destroyed, true)
  } finally {
    closeDockTabOverride = null
    otherWindow.destroy()
    target.page.destroy()
  }
})

test('post-commit renderer hang bounds eval/focus safely and never blocks sweeping another idle tab (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const hungTarget = await opened('post-commit-hung-1')
  const otherTarget = await opened('post-commit-other-1')
  let releaseHungTimeout!: () => void
  const hungTimeoutGate = new Promise<void>((resolve) => {
    releaseHungTimeout = resolve
  })

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab === hungTarget.dockTab) {
      // Renderer commits via IPC, then hangs until bounded post-commit timeout expires with guest still alive.
      assert.ok(options?.closeRequestId)
      assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)
      assert.equal(options.onTimeout?.(), false)
      await hungTimeoutGate

      return { isError: true, content: [{ type: 'text', text: 'post-commit timeout' }] }
    }
    if (
      options?.closeRequestId !== undefined &&
      !confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId)
    ) {
      return { isError: true, content: [{ type: 'text', text: 'denied' }] }
    }
    dockTabs.get(call.dockTab)?.destroy()

    return { content: [] }
  }
  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    const pendingSweep = sweepIdleBrowserTabs()

    await tick()
    // Even while hungTarget is STILL waiting post-commit, otherTarget in the same sweep already closed!
    assert.equal(otherTarget.page.destroyed, true)

    // Another idle tab opened and swept while hungTarget is still stuck closes cleanly in a new sweep.
    const laterTarget = await opened('post-commit-later-1')

    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 1)
    assert.equal(laterTarget.page.destroyed, true)

    // Once hungTarget's bounded post-commit timeout resolves with the guest still alive,
    // eval and focus MUST fail fast with a bounded error and NEVER execute unprotected.
    let evalExecuted = false

    hungTarget.page.executeJavaScript = () => {
      evalExecuted = true

      return Promise.resolve('should-not-run')
    }
    releaseHungTimeout()
    await pendingSweep

    const evalRes = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'post-commit-hung-1',
      tab: hungTarget.page.id,
      script: '1',
    })

    assert.equal(evalRes.isError, true)
    assert.equal(evalExecuted, false)
    assert.match(textOf(evalRes), /closing after an idle sweep/)

    const focusRes = await runBrowserCall({
      action: 'focus',
      team: 't1',
      session: 'post-commit-hung-1',
      dockTab: hungTarget.dockTab,
    })

    assert.equal(focusRes.isError, true)
    assert.match(textOf(focusRes), /closing after an idle sweep/)
  } finally {
    closeDockTabOverride = null
    hungTarget.page.destroy()
    otherTarget.page.destroy()
  }
})

test('opener in committedClosing rejects commands on descendant popups until close resolves (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const opener = await opened('ancestor-closing-1')
  const popup = new Window({ show: false, opacity: 0, webPreferences: { session: browserSession } })
  const grandchild = new Window({
    show: false,
    opacity: 0,
    webPreferences: { session: browserSession },
  })
  let confirmNotClosedLate: (() => void) | undefined

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== opener.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    // Renderer commits via IPC, then times out post-commit leaving opener in committedClosing.
    assert.ok(options?.closeRequestId)
    assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)
    confirmNotClosedLate = options.onConfirmedNotClosed

    return { isError: true, content: [{ type: 'text', text: 'post-commit timeout' }] }
  }

  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 0)

    // Popups opened from an opener stuck in committedClosing MUST also reject commands.
    opener.page.emit('did-create-window', popup)
    popup.webContents.emit('did-create-window', grandchild)

    let popupEvalRan = false
    let grandchildEvalRan = false

    popup.webContents.executeJavaScript = () => {
      popupEvalRan = true

      return Promise.resolve('popup-ran')
    }
    grandchild.webContents.executeJavaScript = () => {
      grandchildEvalRan = true

      return Promise.resolve('grandchild-ran')
    }

    const popupEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'ancestor-closing-1',
      tab: popup.webContents.id,
      script: '1',
    })
    const popupNavigate = await runBrowserCall({
      action: 'navigate',
      team: 't1',
      session: 'ancestor-closing-1',
      tab: popup.webContents.id,
      url: 'https://example.com/next',
    })
    const grandchildEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'ancestor-closing-1',
      tab: grandchild.webContents.id,
      script: '1',
    })

    assert.equal(popupEval.isError, true)
    assert.match(textOf(popupEval), /closing after an idle sweep/)
    assert.equal(popupEvalRan, false)
    assert.equal(popupNavigate.isError, true)
    assert.match(textOf(popupNavigate), /closing after an idle sweep/)
    assert.equal(grandchildEval.isError, true)
    assert.match(textOf(grandchildEval), /closing after an idle sweep/)
    assert.equal(grandchildEvalRan, false)

    // If a late explicit confirmation arrives that the opener was NOT removed, popups recover cleanly.
    confirmNotClosedLate?.()
    const recovered = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'ancestor-closing-1',
      tab: grandchild.webContents.id,
      script: '1',
    })

    assert.equal(recovered.isError, undefined)
    assert.equal(grandchildEvalRan, true)
    assert.equal(textOf(recovered), 'grandchild-ran')
  } finally {
    closeDockTabOverride = null
    grandchild.destroy()
    popup.destroy()
    opener.page.destroy()
  }
})

test('confirmed post-commit non-removal clears committedClosing while lost-response timeout preserves it (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const confirmedFailTab = await opened('post-commit-confirmed-fail-1')
  const lostResponseTab = await opened('post-commit-lost-response-1')

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab === confirmedFailTab.dockTab) {
      // Renderer commits via IPC, then store.actions.closeTab throws/fails and confirms non-removal.
      assert.ok(options?.closeRequestId)
      assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)
      options.onConfirmedNotClosed?.()

      return { isError: true, content: [{ type: 'text', text: 'closeTab failed' }] }
    }
    if (call.dockTab === lostResponseTab.dockTab) {
      // Renderer commits via IPC, then times out with no response (indeterminate -> no onConfirmedNotClosed).
      assert.ok(options?.closeRequestId)
      assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)

      return { isError: true, content: [{ type: 'text', text: 'post-commit timeout' }] }
    }
    dockTabs.get(call.dockTab)?.destroy()

    return { content: [] }
  }

  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 0)

    // (a) Confirmed non-removal clears committedClosing so both eval and focus work again.
    confirmedFailTab.page.script = Promise.resolve('recovered-ok')
    const recoveredEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'post-commit-confirmed-fail-1',
      tab: confirmedFailTab.page.id,
      script: '1',
    })

    assert.equal(recoveredEval.isError, undefined)
    assert.equal(textOf(recoveredEval), 'recovered-ok')

    const recoveredFocus = await runBrowserCall({
      action: 'focus',
      team: 't1',
      session: 'post-commit-confirmed-fail-1',
      dockTab: confirmedFailTab.dockTab,
    })

    assert.equal(recoveredFocus.isError, undefined)

    // (b) Lost-response timeout preserves committedClosing so eval and focus stay blocked.
    let lostEvalRan = false

    lostResponseTab.page.executeJavaScript = () => {
      lostEvalRan = true

      return Promise.resolve('should-not-run')
    }
    const blockedEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'post-commit-lost-response-1',
      tab: lostResponseTab.page.id,
      script: '1',
    })
    const blockedFocus = await runBrowserCall({
      action: 'focus',
      team: 't1',
      session: 'post-commit-lost-response-1',
      dockTab: lostResponseTab.dockTab,
    })

    assert.equal(blockedEval.isError, true)
    assert.equal(lostEvalRan, false)
    assert.match(textOf(blockedEval), /closing after an idle sweep/)
    assert.equal(blockedFocus.isError, true)
    assert.match(textOf(blockedFocus), /closing after an idle sweep/)
  } finally {
    closeDockTabOverride = null
    confirmedFailTab.page.destroy()
    lostResponseTab.page.destroy()
  }
})

test('opener destroyed before descendant popups preserves committedClosing on child and grandchild until their own destroyed (MEP-909)', async (t) => {
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const opener = await opened('cascade-destroy-1')
  const popup = new Window({ show: false, opacity: 0, webPreferences: { session: browserSession } })
  const grandchild = new Window({
    show: false,
    opacity: 0,
    webPreferences: { session: browserSession },
  })

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== opener.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    assert.ok(options?.closeRequestId)
    assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)
    // Opener emits `destroyed` FIRST while Electron has not yet destroyed child/grandchild popups.
    opener.page.destroy()

    return { content: [] }
  }

  try {
    // Open popup tree and age every node past TTL so opener is eligible for idle close.
    opener.page.emit('did-create-window', popup)
    popup.webContents.emit('did-create-window', grandchild)
    // Keep popups alive during sweep (override popup window destroy to simulate async Electron cascade).
    const realPopupDestroy = popup.destroy.bind(popup)
    const realGrandchildDestroy = grandchild.destroy.bind(grandchild)

    popup.destroy = () => {}
    grandchild.destroy = () => {}

    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    await sweepIdleBrowserTabs()

    // Opener is already destroyed, while popup and grandchild are still alive awaiting async teardown.
    assert.equal(opener.page.destroyed, true)
    assert.equal(popup.webContents.destroyed, false)
    assert.equal(grandchild.webContents.destroyed, false)
    assert.deepEqual(await listed('cascade-destroy-1'), [])

    let popupEvalRan = false
    let grandchildEvalRan = false

    popup.webContents.executeJavaScript = () => {
      popupEvalRan = true

      return Promise.resolve('popup-ran')
    }
    grandchild.webContents.executeJavaScript = () => {
      grandchildEvalRan = true

      return Promise.resolve('grandchild-ran')
    }

    const popupEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'cascade-destroy-1',
      tab: popup.webContents.id,
      script: '1',
    })
    const grandchildEvalBeforePopupDestroy = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'cascade-destroy-1',
      tab: grandchild.webContents.id,
      script: '1',
    })

    assert.equal(popupEval.isError, true)
    assert.match(textOf(popupEval), /closing after an idle sweep/)
    assert.equal(popupEvalRan, false)
    assert.equal(grandchildEvalBeforePopupDestroy.isError, true)
    assert.match(textOf(grandchildEvalBeforePopupDestroy), /closing after an idle sweep/)
    assert.equal(grandchildEvalRan, false)

    // Child popup destroys next; grandchild MUST stay blocked until grandchild itself emits `destroyed`.
    realPopupDestroy()
    assert.equal(popup.webContents.destroyed, true)
    assert.equal(grandchild.webContents.destroyed, false)

    const grandchildEvalAfterPopupDestroy = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'cascade-destroy-1',
      tab: grandchild.webContents.id,
      script: '1',
    })

    assert.equal(grandchildEvalAfterPopupDestroy.isError, true)
    assert.match(textOf(grandchildEvalAfterPopupDestroy), /closing after an idle sweep/)
    assert.equal(grandchildEvalRan, false)

    // Once grandchild emits its own `destroyed`, it is fully cleaned up.
    realGrandchildDestroy()
    const afterOwnDestroy = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'cascade-destroy-1',
      tab: grandchild.webContents.id,
      script: '1',
    })

    assert.equal(afterOwnDestroy.isError, true)
    assert.match(textOf(afterOwnDestroy), /not one this conversation opened/)
  } finally {
    closeDockTabOverride = null
    if (!grandchild.destroyed) grandchild.webContents.destroy()
    if (!popup.destroyed) popup.webContents.destroy()
    opener.page.destroy()
  }
})

test('renderer returning true without immediate webContents destroy keeps guest guarded until native destroyed or fallback teardown (MEP-909)', async (t) => {
  const asyncTab = await opened('teardown-async-1')
  const orphanTab = await opened('teardown-orphan-1')
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  const orphanPopup = new Window({
    show: false,
    opacity: 0,
    webPreferences: { session: browserSession },
  })

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab === asyncTab.dockTab || call.dockTab === orphanTab.dockTab) {
      // Renderer commits and confirms store removal (`stillPresent() === false`), yet guest is NOT destroyed yet.
      assert.ok(options?.closeRequestId)
      assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)

      return { content: [{ type: 'text', text: JSON.stringify({ closed: call.dockTab }) }] }
    }
    dockTabs.get(call.dockTab)?.destroy()

    return { content: [] }
  }

  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 2)

    // Both guests are still alive in Electron; neither is exposed in `tabs`, and both reject eval/focus.
    assert.equal(asyncTab.page.destroyed, false)
    assert.equal(orphanTab.page.destroyed, false)
    assert.deepEqual(await listed('teardown-async-1'), [])
    assert.deepEqual(await listed('teardown-orphan-1'), [])

    // Even a popup attached to the tearing-down orphanTab cannot execute commands.
    orphanTab.page.emit('did-create-window', orphanPopup)

    let asyncEvalRan = false
    let orphanEvalRan = false
    let popupEvalRan = false

    asyncTab.page.executeJavaScript = () => {
      asyncEvalRan = true

      return Promise.resolve('should-not-run')
    }
    orphanTab.page.executeJavaScript = () => {
      orphanEvalRan = true

      return Promise.resolve('should-not-run')
    }
    orphanPopup.webContents.executeJavaScript = () => {
      popupEvalRan = true

      return Promise.resolve('should-not-run')
    }

    const asyncEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'teardown-async-1',
      tab: asyncTab.page.id,
      script: '1',
    })
    const orphanEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'teardown-orphan-1',
      tab: orphanTab.page.id,
      script: '1',
    })
    const orphanFocus = await runBrowserCall({
      action: 'focus',
      team: 't1',
      session: 'teardown-orphan-1',
      dockTab: orphanTab.dockTab,
    })
    const popupEval = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'teardown-orphan-1',
      tab: orphanPopup.webContents.id,
      script: '1',
    })

    assert.equal(asyncEval.isError, true)
    assert.match(textOf(asyncEval), /closing after an idle sweep/)
    assert.equal(asyncEvalRan, false)
    assert.equal(orphanEval.isError, true)
    assert.match(textOf(orphanEval), /closing after an idle sweep/)
    assert.equal(orphanEvalRan, false)
    assert.equal(orphanFocus.isError, true)
    assert.match(textOf(orphanFocus), /closing after an idle sweep/)
    assert.equal(popupEval.isError, true)
    assert.match(textOf(popupEval), /closing after an idle sweep/)
    assert.equal(popupEvalRan, false)

    // Subcase A: asyncTab finishes native unmount before fallback timeout -> cancels fallback timer cleanly.
    asyncTab.page.destroy()
    assert.deepEqual(asyncTab.page.closeCalls, [])
    const afterAsyncDestroy = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'teardown-async-1',
      tab: asyncTab.page.id,
      script: '1',
    })

    assert.equal(afterAsyncDestroy.isError, true)
    assert.match(textOf(afterAsyncDestroy), /not one this conversation opened/)

    // Subcase B: orphanTab never unmounts (e.g. store subscriber threw) -> bounded fallback force-closes it.
    t.mock.timers.tick(teardownFallbackTimeoutMs)
    assert.deepEqual(asyncTab.page.closeCalls, [])
    assert.deepEqual(orphanTab.page.closeCalls, [{ waitForBeforeUnload: false }])
    assert.equal(orphanTab.page.destroyed, true)

    // After fallback destroys orphanTab, orphanTab is fully removed while orphanPopup stays guarded until its own destroy.
    const afterFallbackOrphan = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'teardown-orphan-1',
      tab: orphanTab.page.id,
      script: '1',
    })
    const popupAfterFallback = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'teardown-orphan-1',
      tab: orphanPopup.webContents.id,
      script: '1',
    })

    assert.equal(afterFallbackOrphan.isError, true)
    assert.match(textOf(afterFallbackOrphan), /not one this conversation opened/)
    assert.equal(popupAfterFallback.isError, true)
    assert.match(textOf(popupAfterFallback), /closing after an idle sweep/)
  } finally {
    closeDockTabOverride = null
    orphanPopup.destroy()
    asyncTab.page.destroy()
    orphanTab.page.destroy()
  }
})

test('late true after post-commit timeout arms teardown fallback and cleans up live guest (MEP-909)', async (t) => {
  const target = await opened('late-true-teardown-1')
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  let fireLateTrue: (() => void) | undefined

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== target.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    assert.ok(options?.closeRequestId)
    assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)
    fireLateTrue = options.onConfirmedClosed

    return { isError: true, content: [{ type: 'text', text: 'post-commit timeout' }] }
  }

  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 0)
    assert.equal(target.page.destroyed, false)
    assert.ok(fireLateTrue)

    // Before late `true` arrives, advancing past TEARDOWN_FALLBACK_TIMEOUT_MS does not force-close yet.
    t.mock.timers.tick(teardownFallbackTimeoutMs)
    assert.equal(target.page.destroyed, false)

    // Late `true` confirms store removal while webview is still alive -> arms bounded teardown fallback.
    fireLateTrue()
    assert.equal(target.page.destroyed, false)
    t.mock.timers.tick(teardownFallbackTimeoutMs)
    assert.deepEqual(target.page.closeCalls, [{ waitForBeforeUnload: false }])
    assert.equal(target.page.destroyed, true)

    const afterCleanup = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'late-true-teardown-1',
      tab: target.page.id,
      script: '1',
    })

    assert.equal(afterCleanup.isError, true)
    assert.match(textOf(afterCleanup), /not one this conversation opened/)
  } finally {
    closeDockTabOverride = null
    target.page.destroy()
  }
})

test('teardown fallback escalates to destroy() when webContents.close() throws or never emits destroyed (MEP-909)', async (t) => {
  const throwTab = await opened('fallback-close-throws-1')
  const silentTab = await opened('fallback-close-silent-1')
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  let throwCloseCalls = 0
  let silentCloseCalls = 0

  throwTab.page.close = () => {
    throwCloseCalls += 1
    throw new Error('close rejected')
  }
  silentTab.page.close = () => {
    silentCloseCalls += 1
  }

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab === throwTab.dockTab || call.dockTab === silentTab.dockTab) {
      assert.ok(options?.closeRequestId)
      assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)

      return { content: [{ type: 'text', text: JSON.stringify({ closed: call.dockTab }) }] }
    }
    dockTabs.get(call.dockTab)?.destroy()

    return { content: [] }
  }

  try {
    t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
    assert.equal(await sweepIdleBrowserTabs(), 2)
    assert.equal(throwTab.page.destroyed, false)
    assert.equal(silentTab.page.destroyed, false)

    // After TEARDOWN_FALLBACK_TIMEOUT_MS, throwing close() escalates to destroy() immediately;
    // silent close() stays guarded until TEARDOWN_DESTROY_ESCALATION_MS expires.
    t.mock.timers.tick(teardownFallbackTimeoutMs)
    assert.equal(throwCloseCalls, 1)
    assert.equal(throwTab.page.destroyed, true)
    assert.equal(silentCloseCalls, 1)
    assert.equal(silentTab.page.destroyed, false)

    // Still guarded during escalation grace window.
    const duringGrace = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'fallback-close-silent-1',
      tab: silentTab.page.id,
      script: '1',
    })

    assert.equal(duringGrace.isError, true)
    assert.match(textOf(duringGrace), /closing after an idle sweep/)

    // Escalation timer fires -> destroy() cleans up silentTab so no orphan remains.
    t.mock.timers.tick(teardownDestroyEscalationMs)
    assert.equal(silentTab.page.destroyed, true)
    const afterEscalation = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'fallback-close-silent-1',
      tab: silentTab.page.id,
      script: '1',
    })

    assert.equal(afterEscalation.isError, true)
    assert.match(textOf(afterEscalation), /not one this conversation opened/)
  } finally {
    closeDockTabOverride = null
    throwTab.page.destroy()
    silentTab.page.destroy()
  }
})

test('repeated post-commit timeout + late false cycles never accumulate destroyed listeners on a live tab (MEP-909)', async (t) => {
  const target = await opened('listener-leak-1')
  const start = Date.now()

  t.mock.timers.enable({ apis: ['Date'], now: start })
  const baselineDestroyedListeners = target.page.listenerCount('destroyed')

  assert.ok(baselineDestroyedListeners >= 1)

  closeDockTabOverride = async (call, options) => {
    if (call.dockTab !== target.dockTab) {
      dockTabs.get(call.dockTab)?.destroy()

      return { content: [] }
    }
    assert.ok(options?.closeRequestId)
    assert.equal(confirmIdleTabCloseIpc(call.dockTab, options.closeRequestId), true)
    // Simulate askClose entering post-commit wait (registering waitForCommittedExit) and then timing out.
    const exitController = new AbortController()
    const waiting = options.waitForCommittedExit?.(exitController.signal)

    assert.equal(target.page.listenerCount('destroyed'), baselineDestroyedListeners + 1)
    exitController.abort()
    await waiting
    assert.equal(target.page.listenerCount('destroyed'), baselineDestroyedListeners)
    // Late `false` arrives after timeout -> clears committedClosing so tab can go through another cycle.
    options.onConfirmedNotClosed?.()

    return { isError: true, content: [{ type: 'text', text: 'post-commit timeout' }] }
  }

  try {
    for (let cycle = 0; cycle < 3; cycle += 1) {
      t.mock.timers.tick(DEFAULT_IDLE_TTL_MS)
      assert.equal(await sweepIdleBrowserTabs(), 0)
      assert.equal(target.page.destroyed, false)
      assert.equal(target.page.listenerCount('destroyed'), baselineDestroyedListeners)
    }

    target.page.script = Promise.resolve('still-healthy')
    const evalRes = await runBrowserCall({
      action: 'eval',
      team: 't1',
      session: 'listener-leak-1',
      tab: target.page.id,
      script: '1',
    })

    assert.equal(evalRes.isError, undefined)
    assert.equal(textOf(evalRes), 'still-healthy')
    assert.equal(target.page.listenerCount('destroyed'), baselineDestroyedListeners)
  } finally {
    closeDockTabOverride = null
    target.page.destroy()
    stopIdleBrowserReaper()
  }
})

test('live preview and explicit private handoff stay on the originating workspace and conversation', async () => {
  const { liveRequest } = await import('../../mexerica/browser-profiles/bridge.ts')
  const { captureHeld } = await import('../../mexerica/vault-totp/capture-guard.ts')
  const session = 'private-step'
  const { page } = await opened(session)
  const host = page.hostWebContents

  assert.ok(host)
  const req = { team: 't1', session, id: page.id, action: 'list' } as const

  assert.equal((await liveRequest(host as never, req)).tabs[0].id, page.id)
  assert.equal((await liveRequest(host as never, { ...req, team: 'not-t1' })).tabs.length, 0)
  assert.equal((await liveRequest(host as never, { ...req, session: 'other' })).tabs.length, 0)
  assert.equal((await liveRequest(new Page({}) as never, req)).tabs.length, 0)
  const call = { team: 't1', session, tab: page.id }

  assert.equal((await runBrowserCall({ ...call, action: 'show' })).isError, undefined)
  const wakes = () => handBacks.filter(({ route }) => route.includes('/private-step/')).length

  await liveRequest(host as never, { ...req, action: 'pause' })
  assert.equal(captureHeld(), true)
  onScreen(page, false)
  appWindow?.emit('hide')
  assert.equal(wakes(), 0)
  const held = await liveRequest(host as never, { ...req, action: 'frame' })

  assert.equal(held.tabs[0].paused, true)
  assert.equal(held.frame, undefined)
  assert.equal(held.tabs[0].origin, '')
  for (const action of [
    'tabs',
    'look',
    'navigate',
    'eval',
    'record_start',
    'screenshot',
    'close',
  ] as const)
    assert.equal((await runBrowserCall({ ...call, action })).isError, true)
  await liveRequest(host as never, { ...req, action: 'resume' })
  await liveRequest(host as never, { ...req, action: 'resume' })
  assert.equal(wakes(), 1)
  assert.equal(captureHeld(), false)
  await runBrowserCall({ ...call, action: 'handoff' })
  assert.equal(captureHeld(), true)
  await liveRequest(host as never, { ...req, action: 'stop' })
  assert.equal(wakes(), 1)
  assert.equal(captureHeld(), false)
  assert.equal((await liveRequest(host as never, req)).tabs.length, 0)
})

test('reply preview checks its execution, tab and window before serving images or controls', async () => {
  const { liveRequest } = await import('../../mexerica/browser-profiles/bridge.ts')
  const { captureHeld } = await import('../../mexerica/vault-totp/capture-guard.ts')
  const session = 'browser-reply'
  const binding = { turn: 'turn-a', operationId: 'nuphos-a', botId: 'bot-a' }
  const { page } = await opened(session, 'https://example.com/start?private=yes', binding)
  const other = await opened(session, undefined, {
    turn: 'turn-b',
    operationId: 'nuphos-b',
    botId: 'bot-b',
  })
  const host = page.hostWebContents

  assert.ok(host)
  appWindow?.show()
  const req = {
    team: 't1',
    session,
    id: page.id,
    action: 'frame',
    turn: binding.turn,
    operation: binding.operationId,
  } as const
  const live = (input: Parameters<typeof liveRequest>[1]) => liveRequest(host as never, input)
  const reply = await live(req)

  assert.deepEqual(
    reply.tabs.map((item) => item.id),
    [page.id],
  )
  assert.equal(reply.tabs[0].origin, 'https://example.com')
  assert.match(reply.frame ?? '', /^data:image\/jpeg;base64,/u)
  assert.equal((await live({ ...req, id: other.page.id })).frame, undefined)
  assert.equal((await live({ ...req, session: 'other-conversation' })).frame, undefined)
  assert.equal((await live({ ...req, turn: 'turn-b' })).frame, undefined)
  await live({ ...req, id: other.page.id, action: 'pause' })
  assert.equal(captureHeld(), false)
  page.previewSafe = false
  assert.equal((await live(req)).frame, undefined)
  page.previewSafe = true
  onScreen(page, true)
  assert.equal((await live(req)).frame, undefined)
  onScreen(page, false)
  const operationId = 'nuphos-c'

  await runBrowserCall({
    ...binding,
    turn: 'turn-c',
    operationId,
    team: 't1',
    session,
    action: 'show',
    tab: page.id,
  })
  assert.equal((await live(req)).frame, undefined)
  await live({ ...req, action: 'pause' })
  assert.equal(captureHeld(), false)
  page.destroy()
  other.page.destroy()
})

test('legacy Work controls never read or operate a tab bound to a reply', async () => {
  const { liveRequest } = await import('../../mexerica/browser-profiles/bridge.ts')
  const { captureHeld } = await import('../../mexerica/vault-totp/capture-guard.ts')
  const session = 'legacy-work-browser'
  const { page } = await opened(session)
  const bound = await opened(session, undefined, { turn: 'turn-new', operationId: 'nuphos-new' })
  const other = await opened('other-legacy-work')
  const host = page.hostWebContents

  assert.ok(host)
  appWindow?.show()
  const req = { team: 't1', session, legacyOnly: true } as const
  const live = (request: Parameters<typeof liveRequest>[1]) => liveRequest(host as never, request)

  assert.deepEqual(
    (await live({ ...req, action: 'list' })).tabs.map((tab) => tab.id),
    [page.id],
  )
  for (const id of [bound.page.id, other.page.id]) {
    assert.equal((await live({ ...req, id, action: 'frame' })).frame, undefined)
    await live({ ...req, id, action: 'pause' })
    assert.equal(captureHeld(), false)
  }
  assert.equal((await live({ ...req, team: 'other', action: 'list' })).tabs.length, 0)
  assert.match(
    (await live({ ...req, id: page.id, action: 'frame' })).frame ?? '',
    /^data:image\/jpeg/u,
  )
  page.previewSafe = false
  assert.equal((await live({ ...req, id: page.id, action: 'frame' })).frame, undefined)
  const control = { ...req, id: page.id }

  await live({ ...control, action: 'pause' })
  assert.equal(captureHeld(), true)
  await live({ ...control, action: 'resume' })
  assert.equal(captureHeld(), false)
  await live({ ...control, action: 'stop' })
  assert.equal((await live({ ...req, action: 'list' })).tabs.length, 0)
  for (const tab of [page, bound.page, other.page]) if (!tab.isDestroyed()) tab.destroy()
})
