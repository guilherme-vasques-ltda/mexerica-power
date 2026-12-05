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
  destroyed = false
  isDestroyed() {
    return this.destroyed
  }
  close() {
    if (this.destroyed) throw new TypeError('Object has been destroyed')
    this.destroyed = true
    this.emit('closed')
  }
}

mock.module('electron', { namedExports: { BaseWindow: FakeWindow, WebContentsView: FakeView } })

const { barState, connectNavigation, frameNavigation, openConnectWindow } =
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

const domainOf = (url: string) => {
  const state = barState(url)

  return state.loading ? '' : state.domain
}

test('the bar keeps the registrable domain whole and apart, in punycode, with a lock only on https', () => {
  assert.deepEqual(barState('https://accounts.google.com/o/oauth2?x=1'), {
    loading: false,
    sub: 'accounts.',
    domain: 'google.com',
    full: 'accounts.google.com',
    secure: true,
  })
  assert.deepEqual(barState('https://login.a.very.long.chain.of.names.example.co.uk/'), {
    loading: false,
    sub: 'login.a.very.long.chain.of.names.',
    domain: 'example.co.uk',
    full: 'login.a.very.long.chain.of.names.example.co.uk',
    secure: true,
  })
  // A name with the final DNS dot is split without it, and nothing is made up.
  assert.deepEqual(barState('https://example.com./'), {
    loading: false,
    sub: '',
    domain: 'example.com.',
    full: 'example.com.',
    secure: true,
  })
  assert.deepEqual(barState('https://www.example.com.:8443/'), {
    loading: false,
    sub: 'www.',
    domain: 'example.com.:8443',
    full: 'www.example.com.:8443',
    secure: true,
  })
  // A private suffix (anyone can own a name under it) counts as one: the owner's name is the domain.
  assert.equal(domainOf('https://evil.github.io/'), 'evil.github.io')
  // A Cyrillic "а" posing as "a" shows as punycode, never as the real name.
  assert.match(domainOf('https://аccounts-google.com/'), /^xn--/)
  assert.deepEqual(barState('http://127.0.0.1:8080/'), {
    loading: false,
    sub: '',
    domain: '127.0.0.1:8080',
    full: '127.0.0.1:8080',
    secure: false,
  })
  assert.deepEqual(barState('about:blank'), {
    loading: false,
    sub: '',
    domain: '',
    full: '',
    secure: false,
  })
})

const shownOn = (bar: FakeContents) =>
  bar.scripts.map((code) => JSON.parse(code.slice('show('.length, -1)) as Record<string, unknown>)

test('the bar names only a page on screen: while a navigation or redirect is pending it says loading', async () => {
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
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  page.emit('did-navigate', {}, 'https://connect.composio.dev/link/x')
  // A redirect while the next page loads names nothing until a page is on screen.
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  page.emit('did-redirect-navigation', nav('https://accounts.google.com/o/oauth2'))
  page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  page.emit('did-frame-navigate', {}, 'https://accounts.google.com/signin', 200, 'OK', true)
  page.emit('did-frame-navigate', {}, 'https://frame.example/', 200, 'OK', false)
  page.emit('did-navigate-in-page', {}, 'https://accounts.google.com/signin#step2', true)
  assert.deepEqual(shownOn(bar), [
    { loading: true },
    { loading: true },
    {
      loading: false,
      sub: 'connect.',
      domain: 'composio.dev',
      full: 'connect.composio.dev',
      secure: true,
    },
    { loading: true },
    {
      loading: false,
      sub: 'accounts.',
      domain: 'google.com',
      full: 'accounts.google.com',
      secure: true,
    },
    {
      loading: false,
      sub: 'accounts.',
      domain: 'google.com',
      full: 'accounts.google.com',
      secure: true,
    },
  ])
  win.close()
})

test('a navigation that fails or stops leaves the bar on the page that stayed', async () => {
  const { win, bar, page } = open()

  bar.emit('did-finish-load')
  page.url = 'https://connect.composio.dev/link/x'
  page.emit('did-navigate', {}, page.url)
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  page.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://slow.example/', true)
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  page.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://frame.example/', false)
  page.emit('did-stop-loading')
  const committed = {
    loading: false,
    sub: 'connect.',
    domain: 'composio.dev',
    full: 'connect.composio.dev',
    secure: true,
  }

  assert.deepEqual(shownOn(bar).slice(-5), [
    committed,
    { loading: true },
    committed,
    { loading: true },
    committed,
  ])
  win.close()
})

test('the bar grows to fit a long registrable domain; the page below moves down, never under it', async () => {
  const {
    win,
    bar,
    page,
    views: [barView, pageView],
  } = open()

  bar.emit('page-title-updated', nav(''), 'height:90')
  assert.equal(barView!.bounds.height, 90)
  assert.deepEqual(pageView!.bounds, { x: 0, y: 90, width: 520, height: 764 - 90 })
  bar.emit('page-title-updated', nav(''), 'height:9999')
  assert.equal(barView!.bounds.height, 160)
  bar.emit('page-title-updated', nav(''), 'height:10')
  assert.equal(barView!.bounds.height, 44)
  // The page's own title never reaches the bar.
  page.emit('page-title-updated', nav(''), 'height:120')
  assert.equal(barView!.bounds.height, 44)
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
  const {
    done,
    bar,
    page,
    views: [barView],
  } = open()

  page.emit('page-title-updated', nav(''), 'open-in-browser')
  assert.equal(bar.closed, false)
  bar.emit('page-title-updated', nav(''), 'open-in-browser')
  // A window on its way out is laid out no more (that hung Electron while it closed).
  bar.emit('page-title-updated', nav(''), 'height:90')
  assert.equal(barView!.bounds.height, 44)
  assert.deepEqual(await done, { browser: true })
  assert.equal(bar.closed && page.closed, true)
  assert.equal(bar.session.cleared && page.session.cleared, true)
})

test('a window closed between the return and its own close keeps the return and throws nothing', async () => {
  const { done, page, win } = open()

  page.emit('will-redirect', nav('mexerica://composio-connection?state=s&code=c'))
  // The parent window closes it first, before the close the return scheduled.
  win.close()
  assert.deepEqual(await done, { returned: 'mexerica://composio-connection?state=s&code=c' })
  await new Promise((resolve) => setImmediate(resolve))
})

test('closing the window first resolves null', async () => {
  const { done, win } = open()

  win.close()
  assert.equal(await done, null)
})
