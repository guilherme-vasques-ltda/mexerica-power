import { randomUUID } from 'node:crypto'

import { BaseWindow, WebContentsView } from 'electron'

import { PLUGINS_BRAND_NAME } from '../../../backend/src/mexerica/brand.ts'
import { t } from '../main/i18n.ts'

/** How a connect window ended: the flow's return link, the person chose the browser, or closed. */
export type ConnectWindowOutcome = { returned: string } | { browser: true } | null

const BAR_HEIGHT = 44
const BROWSER_SIGNAL = 'open-in-browser'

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

/**
 * What the app's bar says about a page: its host (in punycode, so a look-alike name shows as one)
 * and a lock only on https.
 */
export function barOrigin(url: string): { host: string; secure: boolean } {
  const parsed = URL.parse(url)

  return parsed?.host
    ? { host: parsed.host, secure: parsed.protocol === 'https:' }
    : { host: '', secure: false }
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const barPage = () => {
  const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;height:${BAR_HEIGHT}px;display:flex;align-items:center;gap:8px;padding:0 12px;
font:13px system-ui,sans-serif;background:#f3f3f3;color:#222;border-bottom:1px solid #d6d6d6;
box-sizing:border-box;user-select:none}
@media (prefers-color-scheme:dark){body{background:#2a2a2a;color:#eee;border-color:#444}}
#lock{width:14px;height:14px;flex:none}#lock[hidden]{display:none}#host{font-weight:600;flex:1;overflow:hidden;
text-overflow:ellipsis;white-space:nowrap}button{font:inherit;padding:4px 10px;border-radius:6px;
border:1px solid #bbb;background:transparent;color:inherit;cursor:pointer}</style>
<span id="lock" hidden><svg viewBox="0 0 16 16" width="14" height="14" role="img"
aria-label="${escape(t('Secure connection'))}"><path fill="currentColor"
d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z"/></svg></span>
<span id="host"></span><button>${escape(t('Open in browser'))}</button>
<script>
document.querySelector('button').onclick=()=>{document.title='${BROWSER_SIGNAL}'}
window.show=(o)=>{document.getElementById('host').textContent=o.host;document.getElementById('lock').hidden=!o.secure}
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
): Promise<ConnectWindowOutcome> {
  const win = new BaseWindow({
    ...(parent ? { parent, modal: true } : {}),
    width: 520,
    height: 720 + BAR_HEIGHT,
    autoHideMenuBar: true,
    title: PLUGINS_BRAND_NAME,
  })
  const bar = new WebContentsView(viewOptions('bar'))
  const page = new WebContentsView(viewOptions('connect'))
  const sessions = [closedSession(bar), closedSession(page)]
  let shown = barOrigin('')
  let barReady = false
  const show = (next: string) => {
    shown = barOrigin(next)
    if (barReady)
      void bar.webContents.executeJavaScript(`show(${JSON.stringify(shown)})`).catch(() => {})
  }
  const layout = () => {
    const { width, height } = win.getContentBounds()

    bar.setBounds({ x: 0, y: 0, width, height: BAR_HEIGHT })
    page.setBounds({ x: 0, y: BAR_HEIGHT, width, height: Math.max(0, height - BAR_HEIGHT) })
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
      win.close()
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
    contents.on('did-navigate', (_event, next) => show(next))
    contents.on('did-navigate-in-page', (_event, next, isMainFrame) => {
      if (isMainFrame) show(next)
    })
    contents.on('did-redirect-navigation', (event) => {
      if (event.isMainFrame) show(event.url)
    })
    contents.on('did-fail-load', () => show(contents.getURL()))
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))

    bar.webContents.on('will-navigate', (event) => event.preventDefault())
    bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // The bar's own button: the page below has no way to set the bar's title.
    bar.webContents.on('page-title-updated', (event, title) => {
      event.preventDefault()
      if (title === BROWSER_SIGNAL) finish({ browser: true })
    })
    bar.webContents.on('did-finish-load', () => {
      barReady = true
      show(contents.getURL() || url)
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
