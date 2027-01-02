import { session, WebContentsView } from 'electron'
import { cookieToRestore } from './cookie-admission.ts'
import type { Cookie, CookiesSetDetails, Session } from 'electron'

const fields = new Set([
  'name',
  'value',
  'domain',
  'path',
  'expires',
  'size',
  'httpOnly',
  'secure',
  'session',
  'sameSite',
  'priority',
  'sourceScheme',
  'sourcePort',
])
const sameSite = {
  None: 'no_restriction',
  Lax: 'lax',
  Strict: 'strict',
} as const

function restorable(item: unknown, now: number) {
  if (!item || typeof item !== 'object') return null
  const raw = item as Record<string, unknown>

  if (
    Object.keys(raw).some((name) => !fields.has(name)) ||
    raw.sourceScheme !== 'Secure' ||
    raw.session !== false ||
    typeof raw.expires !== 'number' ||
    typeof raw.name !== 'string' ||
    typeof raw.value !== 'string' ||
    typeof raw.domain !== 'string' ||
    typeof raw.path !== 'string' ||
    typeof raw.secure !== 'boolean' ||
    typeof raw.httpOnly !== 'boolean'
  )
    return null
  const site =
    raw.sameSite === undefined
      ? 'unspecified'
      : typeof raw.sameSite === 'string' && Object.hasOwn(sameSite, raw.sameSite)
        ? sameSite[raw.sameSite as keyof typeof sameSite]
        : null

  if (!site) return null
  const cookie: Cookie = {
    name: raw.name,
    value: raw.value,
    domain: raw.domain,
    hostOnly: !raw.domain.startsWith('.'),
    path: raw.path,
    secure: raw.secure,
    httpOnly: raw.httpOnly,
    sameSite: site,
    session: raw.session,
    expirationDate: raw.expires,
  }

  return cookieToRestore(cookie, false, now)
}

async function cornerCookieInventory(own: Session, signal: AbortSignal): Promise<unknown[] | null> {
  if (signal.aborted || own === session.defaultSession || own.storagePath !== null) return null
  const helper = new WebContentsView({
    webPreferences: {
      session: own,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      webviewTag: false,
      devTools: false,
    },
  }).webContents
  const close = () => {
    if (!helper.isDestroyed()) helper.close({ waitForBeforeUnload: false })
  }
  let attached = false

  signal.addEventListener('abort', close, { once: true })
  helper.setWindowOpenHandler(() => ({ action: 'deny' }))
  helper.on('will-frame-navigate', (event) => event.preventDefault())
  try {
    await helper.loadURL('about:blank')
    if (signal.aborted || helper.isDestroyed() || helper.debugger.isAttached()) return null
    helper.debugger.attach('1.3')
    attached = true
    const result: unknown = await helper.debugger.sendCommand('Network.getAllCookies')

    if (signal.aborted || !result || typeof result !== 'object' || !('cookies' in result))
      return null
    if (!Array.isArray(result.cookies) || result.cookies.length > 1000) return null

    return result.cookies as unknown[]
  } catch {
    return null
  } finally {
    signal.removeEventListener('abort', close)
    if (attached && !helper.isDestroyed() && helper.debugger.isAttached()) helper.debugger.detach()
    close()
  }
}

export async function readCornerCookies(
  own: Session,
  signal: AbortSignal,
): Promise<CookiesSetDetails[] | null> {
  const items = await cornerCookieInventory(own, signal)
  const now = Date.now() / 1000

  return items?.flatMap((item) => restorable(item, now) ?? []) ?? null
}

export async function allowsCornerSendCookies(
  own: Session,
  url: URL,
  header: string | undefined,
  signal: AbortSignal,
) {
  if (!header) return true
  const items = await cornerCookieInventory(own, signal)

  return (
    items?.every((item) => {
      if (
        !item ||
        typeof item !== 'object' ||
        !('domain' in item) ||
        typeof item.domain !== 'string'
      )
        return false
      const domain = item.domain.replace(/^\./u, '')

      if (url.hostname !== domain && !url.hostname.endsWith(`.${domain}`)) return true

      return !('partitionKey' in item) && !('partitionKeyOpaque' in item)
    }) === true
  )
}
