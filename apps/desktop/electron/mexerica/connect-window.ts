import { randomUUID } from 'node:crypto'

import { BaseWindow, WebContentsView } from 'electron'
import { getDomain } from 'tldts'

import { PLUGINS_BRAND_NAME } from '../../../backend/src/mexerica/brand.ts'
import { t } from '../main/i18n.ts'

/** How a connect window ended: the flow's return link, the person chose the browser, or closed. */
export type ConnectWindowOutcome = { returned: string } | { browser: true } | null

const BAR_HEIGHT = 44
const BAR_MAX_HEIGHT = 160
const BROWSER_SIGNAL = 'open-in-browser'
const HEIGHT_SIGNAL = /^height:(\d+)$/

/** What the window does with a page about to open in it: only https pages load there. */
export function connectNavigation(
  url: string,
  isReturn: (url: string) => boolean,
): 'return' | 'allow' | 'block' {
  if (isReturn(url)) return 'return'
  const parsed = URL.parse(url)

  return parsed?.protocol === 'https:' && !parsed.username && !parsed.password ? 'allow' : 'block'
}

/** A frame inside the page loads https too, or starts empty; it never ends the flow. */
export function frameNavigation(url: string): 'allow' | 'block' {
  return url === 'about:blank' || connectNavigation(url, () => false) === 'allow'
    ? 'allow'
    : 'block'
}

/** What the app's bar shows: the page being loaded, or the host of the page on screen. */
export type BarState =
  { loading: true } | { loading: false; sub: string; domain: string; full: string; secure: boolean }

/**
 * The bar's text for a page on screen: its host in punycode (a look-alike name shows as one), split
 * so the registrable domain (eTLD+1, with private suffixes such as github.io) is always shown whole
 * and in bold, and a lock only on https.
 */
export function barState(url: string): BarState {
  const parsed = URL.parse(url)

  if (!parsed?.hostname) return { loading: false, sub: '', domain: '', full: '', secure: false }
  // A fully qualified name ends in a dot, which the suffix list does not count: split without it.
  const dot = parsed.hostname.endsWith('.') ? '.' : ''
  const hostname = parsed.hostname.slice(0, parsed.hostname.length - dot.length)
  const found = getDomain(hostname, { allowPrivateDomains: true })
  const domain = found && hostname.endsWith(found) ? found : hostname
  const port = parsed.port ? `:${parsed.port}` : ''

  return {
    loading: false,
    sub: hostname.slice(0, hostname.length - domain.length),
    domain: domain + dot + port,
    full: parsed.host,
    secure: parsed.protocol === 'https:',
  }
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

// The subdomain gives way first and is cut on its left, never the registrable domain; one too long
// for a line wraps, and the bar grows to fit it (it reports its height in its own title).
const barPage = () => {
  const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;min-height:${BAR_HEIGHT}px;display:flex;align-items:center;gap:8px;padding:6px 12px;
font:13px system-ui,sans-serif;background:#f3f3f3;color:#222;border-bottom:1px solid #d6d6d6;
box-sizing:border-box;user-select:none;overflow:hidden}
@media (prefers-color-scheme:dark){body{background:#2a2a2a;color:#eee;border-color:#444}}
#lock{width:14px;height:14px;flex:none}[hidden]{display:none!important}
#where{flex:1;min-width:0;display:flex;align-items:center}
#sub{flex:0 1 auto;min-width:0;overflow:hidden;display:flex;justify-content:flex-end;white-space:nowrap}
#domain{flex:0 0 auto;max-width:100%;font-weight:700;overflow-wrap:anywhere;line-height:15px}
#loading{color:#777}
button{flex:none;font:inherit;padding:4px 10px;border-radius:6px;border:1px solid #bbb;
background:transparent;color:inherit;cursor:pointer}</style>
<span id="lock" hidden><svg viewBox="0 0 16 16" width="14" height="14" role="img"
aria-label="${escape(t('Secure connection'))}"><path fill="currentColor"
d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z"/></svg></span>
<span id="where"><span id="cut" hidden>…</span><span id="sub"><span id="subText"></span></span><span
id="domain"></span>
<span id="loading">${escape(t('Loading…'))}</span></span><button>${escape(t('Open in browser'))}</button>
<script>
const $=(id)=>document.getElementById(id)
const fit=()=>{
  $('cut').hidden=$('sub').hidden||$('subText').offsetWidth<=$('sub').clientWidth
  if(document.title!=='${BROWSER_SIGNAL}')document.title='height:'+Math.ceil(document.body.getBoundingClientRect().height)
}
document.querySelector('button').onclick=()=>{document.title='${BROWSER_SIGNAL}'}
window.show=(o)=>{
  $('loading').hidden=!o.loading;$('sub').hidden=o.loading;$('domain').hidden=o.loading
  $('lock').hidden=o.loading||!o.secure
  $('subText').textContent=o.loading?'':o.sub;$('domain').textContent=o.loading?'':o.domain
  $('where').title=o.loading?'':o.full;fit()
}
addEventListener('resize',fit)
</script>`

  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

/** In-memory session of its own, wiped when the window closes, and no permissions or downloads. */
function closedSession(view: WebContentsView) {
  const { session } = view.webContents

  session.setPermissionRequestHandler((_wc, _permission, grant) => grant(false))
  session.setPermissionCheckHandler(() => false)
  session.setDevicePermissionHandler(() => false)
  session.on('will-download', (event) => event.preventDefault())

  return session
}

const viewOptions = (name: string) => ({
  webPreferences: {
    partition: `mexerica-plugins-${name}-${randomUUID()}`,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
  },
})

/**
 * Opens a Mexerica Plugins sign-in or key page in a window over the app (the page refuses to sit
 * inside the app's own page). A bar the page cannot draw over shows where the person is, on every
 * navigation and redirect, and offers the browser instead. Only https loads, no popup or new
 * window opens, and only the main frame's return link ends the flow; it is never handed to the
 * system. Closing the window first resolves null.
 */
export function openConnectWindow(
  parent: BaseWindow | null,
  url: string,
  isReturn: (url: string) => boolean,
  { title = PLUGINS_BRAND_NAME, width = 520 }: { title?: string; width?: number } = {},
): Promise<ConnectWindowOutcome> {
  const win = new BaseWindow({
    ...(parent ? { parent, modal: true } : {}),
    width,
    height: 720 + BAR_HEIGHT,
    minWidth: 420,
    autoHideMenuBar: true,
    title,
  })
  const bar = new WebContentsView(viewOptions('bar'))
  const page = new WebContentsView(viewOptions('connect'))
  const sessions = [closedSession(bar), closedSession(page)]
  let shown: BarState = { loading: true }
  let barReady = false
  let barHeight = BAR_HEIGHT
  const render = (next: BarState) => {
    shown = next
    if (barReady)
      void bar.webContents.executeJavaScript(`show(${JSON.stringify(shown)})`).catch(() => {})
  }
  // Only a page already on screen names itself: a navigation or redirect still pending says
  // "Loading…", and one that fails or stops leaves the page that stayed.
  const show = (next: string) => render(barState(next))
  const layout = () => {
    if (win.isDestroyed()) return
    const { width, height } = win.getContentBounds()

    bar.setBounds({ x: 0, y: 0, width, height: barHeight })
    page.setBounds({ x: 0, y: barHeight, width, height: Math.max(0, height - barHeight) })
  }

  win.contentView.addChildView(bar)
  win.contentView.addChildView(page)
  layout()
  win.on('resize', layout)

  return new Promise((resolve) => {
    let outcome: ConnectWindowOutcome = null
    const finish = (next: Exclude<ConnectWindowOutcome, null>) => {
      if (outcome !== null) return
      outcome = next
      // Not inside the event of a view about to be closed with the window.
      setImmediate(() => {
        if (!win.isDestroyed()) win.close()
      })
    }
    const guard = (event: { url: string; isMainFrame: boolean; preventDefault: () => void }) => {
      if (!event.isMainFrame) {
        if (frameNavigation(event.url) === 'block') event.preventDefault()

        return
      }
      const kind = connectNavigation(event.url, isReturn)

      if (kind === 'allow') return
      event.preventDefault()
      if (kind === 'return') finish({ returned: event.url })
    }
    const contents = page.webContents

    contents.on('will-navigate', guard)
    contents.on('will-frame-navigate', guard)
    contents.on('will-redirect', guard)
    contents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) render({ loading: true })
    })
    contents.on('did-navigate', (_event, next) => show(next))
    contents.on('did-frame-navigate', (_event, next, _code, _status, isMainFrame) => {
      if (isMainFrame) show(next)
    })
    contents.on('did-navigate-in-page', (_event, next, isMainFrame) => {
      if (isMainFrame) show(next)
    })
    contents.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
      if (isMainFrame) show(contents.getURL())
    })
    contents.on('did-stop-loading', () => {
      if (shown.loading) show(contents.getURL())
    })
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))

    bar.webContents.on('will-navigate', (event) => event.preventDefault())
    bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // The bar's own button: the page below has no way to set the bar's title.
    bar.webContents.on('page-title-updated', (event, title) => {
      event.preventDefault()
      if (title === BROWSER_SIGNAL) finish({ browser: true })
      const needed = Number(HEIGHT_SIGNAL.exec(title)?.[1])

      if (needed > 0 && outcome === null) {
        barHeight = Math.min(BAR_MAX_HEIGHT, Math.max(BAR_HEIGHT, needed))
        layout()
      }
    })
    bar.webContents.on('did-finish-load', () => {
      barReady = true
      render(shown)
    })

    win.on('closed', () => {
      for (const view of [bar, page]) view.webContents.close()
      for (const session of sessions) void session.clearStorageData().catch(() => {})
      resolve(outcome)
    })
    void bar.webContents.loadURL(barPage()).catch(() => {})
    void contents.loadURL(url).catch(() => {
      // The page shows the failure; the bar still offers the browser, and closing cancels.
    })
  })
}
