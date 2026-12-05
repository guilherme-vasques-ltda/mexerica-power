import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

type Nav = { url: string; isMainFrame: boolean; preventDefault: () => void; prevented?: boolean }

class FakeSession extends EventEmitter {
  permission?: (wc: unknown, permission: string, grant: (ok: boolean) => void) => void
  check?: () => boolean
  device?: () => boolean
  cleared = false
  setPermissionRequestHandler(handler: FakeSession['permission']) {
    this.permission = handler
  }
  setPermissionCheckHandler(handler: () => boolean) {
    this.check = handler
  }
  setDevicePermissionHandler(handler: () => boolean) {
    this.device = handler
  }
  async clearStorageData() {
    this.cleared = true
  }
}

class FakeContents extends EventEmitter {
  session = new FakeSession()
  url = ''
  loaded: string[] = []
  scripts: string[] = []
  closed = false
  openHandler?: (details: { url: string }) => { action: string }
  async loadURL(url: string) {
    this.loaded.push(url)
  }
  getURL() {
    return this.url
  }
  async executeJavaScript(code: string) {
    this.scripts.push(code)
  }
  setWindowOpenHandler(handler: FakeContents['openHandler']) {
    this.openHandler = handler
  }
  close() {
    this.closed = true
  }
}

const views: FakeView[] = []
const windows: FakeWindow[] = []

class FakeView {
  webContents = new FakeContents()
  options: { webPreferences: Record<string, unknown> }
  bounds = { x: 0, y: 0, width: 0, height: 0 }
  constructor(options: FakeView['options']) {
    this.options = options
    views.push(this)
  }
  setBounds(bounds: FakeView['bounds']) {
    this.bounds = bounds
  }
}

class FakeWindow extends EventEmitter {
  options: Record<string, unknown>
  children: FakeView[] = []
  contentView = { addChildView: (view: FakeView) => this.children.push(view) }
  constructor(options: Record<string, unknown>) {
    super()
    this.options = options
    windows.push(this)
  }
  getContentBounds() {
    return { x: 0, y: 0, width: 520, height: 764 }
  }
  close() {
    this.emit('closed')
  }
}

mock.module('electron', { namedExports: { BaseWindow: FakeWindow, WebContentsView: FakeView } })

const { barOrigin, connectNavigation, frameNavigation, openConnectWindow } =
  await import('./connect-window.ts')

const isReturn = (url: string) => url.startsWith('mexerica://composio-connection?state=s')

const nav = (url: string, isMainFrame = true): Nav => {
  const event: Nav = {
    url,
    isMainFrame,
    preventDefault: () => {
      event.prevented = true
    },
  }

  return event
}

function open() {
  views.length = 0
  const done = openConnectWindow(null, 'https://connect.composio.dev/link/x', isReturn)
  const [bar, page] = views as [FakeView, FakeView]

  return {
    done,
    win: windows.at(-1)!,
    bar: bar.webContents,
    page: page.webContents,
    views: [bar, page],
  }
}

test('the connect window loads https pages and stops at the return link', () => {
  assert.equal(connectNavigation('https://connect.composio.dev/link/x', isReturn), 'allow')
  assert.equal(connectNavigation('https://accounts.google.com/o/oauth2', isReturn), 'allow')
  assert.equal(
    connectNavigation('mexerica://composio-connection?state=s&code=c', isReturn),
    'return',
  )
})

test('any other scheme, or a link carrying a login, never loads there', () => {
  for (const url of [
    'http://connect.composio.dev/link/x',
    'file:///etc/passwd',
    'data:text/html,x',
    'blob:https://a/b',
    // A script link, spelled apart so lint does not take it for code here.
    ['javascript', 'alert(1)'].join(':'),
    'mexerica://open?path=/x',
    'nuphos://composio-connection?state=s',
    'https://user:pass@connect.composio.dev/',
    'not a url',
  ])
    assert.equal(connectNavigation(url, isReturn), 'block', url)
})

test('a frame inside the page loads https or starts empty, nothing inline, and never ends the flow', () => {
  for (const url of ['https://www.google.com/recaptcha', 'about:blank'])
    assert.equal(frameNavigation(url), 'allow', url)
  for (const url of [
    'about:srcdoc',
    'data:text/html,x',
    'blob:https://a/b',
    'http://a.example/',
    'file:///etc/passwd',
    'mexerica://open?path=/x',
    'mexerica://composio-connection?state=s',
  ])
    assert.equal(frameNavigation(url), 'block', url)
})

test('the bar shows the host in punycode, and a lock only on https', () => {
  assert.deepEqual(barOrigin('https://accounts.google.com/o/oauth2?x=1'), {
    host: 'accounts.google.com',
    secure: true,
  })
  // A Cyrillic "а" posing as "a" shows as punycode, never as the real name.
  assert.match(barOrigin('https://аccounts.google.com/').host, /^xn--/)
  assert.deepEqual(barOrigin('http://a.example:8080/'), { host: 'a.example:8080', secure: false })
  assert.deepEqual(barOrigin('about:blank'), { host: '', secure: false })
})

test('the bar is a view of its own above the page, updated on every navigation and redirect', async () => {
  const {
    win,
    bar,
    page,
    views: [barView, pageView],
  } = open()

  assert.deepEqual(win.children, [barView, pageView])
  assert.equal(barView!.bounds.y, 0)
  assert.equal(pageView!.bounds.y, barView!.bounds.height)
  assert.ok(barView!.bounds.height > 0)
  assert.match(bar.loaded[0]!, /^data:text\/html/)
  assert.deepEqual(page.loaded, ['https://connect.composio.dev/link/x'])
  assert.notEqual(
    barView!.options.webPreferences.partition,
    pageView!.options.webPreferences.partition,
  )
  bar.emit('did-finish-load')
  page.url = 'https://connect.composio.dev/link/x'
  page.emit('did-redirect-navigation', nav('https://accounts.google.com/o/oauth2'))
  page.emit('did-navigate', {}, 'https://accounts.google.com/signin')
  page.emit('did-redirect-navigation', nav('https://frame.example/', false))
  page.emit('did-navigate-in-page', {}, 'https://accounts.google.com/signin#step2', true)
  page.emit('did-fail-load')
  assert.deepEqual(
    bar.scripts.map((code) => JSON.parse(code.slice('show('.length, -1))),
    [
      { host: 'connect.composio.dev', secure: true },
      { host: 'accounts.google.com', secure: true },
      { host: 'accounts.google.com', secure: true },
      { host: 'accounts.google.com', secure: true },
      { host: 'connect.composio.dev', secure: true },
    ],
  )
  win.close()
})

test('the page loads only https in any frame, opens no popup or download, and asks for nothing', async () => {
  const { win, page, bar } = open()

  for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect']) {
    for (const url of ['http://a.example/', 'data:text/html,x', 'blob:https://a/b', 'file:///x']) {
      const main = nav(url)
      const frame = nav(url, false)

      page.emit(event, main)
      page.emit(event, frame)
      assert.equal(main.prevented, true, `${event} ${url}`)
      assert.equal(frame.prevented, true, `${event} frame ${url}`)
    }
    const ok = nav('https://accounts.google.com/')

    page.emit(event, ok)
    assert.equal(ok.prevented, undefined)
  }
  for (const contents of [page, bar]) {
    assert.deepEqual(contents.openHandler!({ url: 'https://accounts.google.com/' }), {
      action: 'deny',
    })
    assert.deepEqual(contents.openHandler!({ url: 'mexerica://composio-connection?state=s' }), {
      action: 'deny',
    })
    const download = nav('https://a.example/file.zip')

    contents.session.emit('will-download', download)
    assert.equal(download.prevented, true)
    let granted: boolean | undefined

    contents.session.permission!(null, 'media', (ok) => {
      granted = ok
    })
    assert.equal(granted, false)
    assert.equal(contents.session.check!(), false)
    assert.equal(contents.session.device!(), false)
  }
  const barNav = nav('https://evil.example/')

  bar.emit('will-navigate', barNav)
  assert.equal(barNav.prevented, true)
  win.close()
})

test('only the main frame return ends the flow; a frame or popup return does not', async () => {
  const { done, page } = open()
  const frame = nav('mexerica://composio-connection?state=s&code=f', false)

  page.emit('will-frame-navigate', frame)
  assert.equal(frame.prevented, true)
  page.emit('will-redirect', nav('mexerica://composio-connection?state=s&code=c'))
  assert.deepEqual(await done, { returned: 'mexerica://composio-connection?state=s&code=c' })
})

test('"Open in browser" in the bar ends the window with the browser; closing wipes both sessions', async () => {
  const { done, bar, page } = open()

  page.emit('page-title-updated', nav(''), 'open-in-browser')
  assert.equal(bar.closed, false)
  bar.emit('page-title-updated', nav(''), 'open-in-browser')
  assert.deepEqual(await done, { browser: true })
  assert.equal(bar.closed && page.closed, true)
  assert.equal(bar.session.cleared && page.session.cleared, true)
})

test('closing the window first resolves null', async () => {
  const { done, win } = open()

  win.close()
  assert.equal(await done, null)
})
