import type { SitePermission } from '../../../shared/mexerica/browser-profiles.ts'
import type { Session, WebContents } from 'electron'

type Permit = { permission: SitePermission; origin: string }
const pending = new WeakMap<WebContents, Permit>()

export function permitOnce(page: WebContents, origin: string, permission: SitePermission | null) {
  pending.delete(page)
  if (!permission) return
  if (
    !['media', 'geolocation', 'notifications'].includes(permission) ||
    !origin.startsWith('https://')
  )
    throw new Error('Invalid permission')
  const permit = { permission, origin }

  pending.set(page, permit)
  const expire = () => {
    if (pending.get(page) === permit) pending.delete(page)
  }

  page.once('did-start-navigation', expire)
  setTimeout(expire, 60_000).unref()
}
function allowed(page: WebContents | null, permission: string, origin: string) {
  if (permission === 'clipboard-sanitized-write') return true
  if (!page || !URL.canParse(page.getURL())) return false
  const grant = pending.get(page)

  return (
    grant?.permission === permission &&
    grant.origin === origin &&
    new URL(page.getURL()).origin === origin
  )
}
export function guardPermissions(
  browser: Pick<
    Session,
    'setPermissionCheckHandler' | 'setPermissionRequestHandler' | 'setDevicePermissionHandler'
  >,
) {
  browser.setPermissionCheckHandler((page, permission, origin) => allowed(page, permission, origin))
  browser.setPermissionRequestHandler((page, permission, callback, details) => {
    if (permission === 'clipboard-sanitized-write') return callback(true)
    if (!details?.isMainFrame || !URL.canParse(details.requestingUrl)) return callback(false)
    const ok = allowed(page, permission, new URL(details.requestingUrl).origin)

    if (ok) pending.delete(page)
    callback(ok)
  })
  browser.setDevicePermissionHandler(() => false)
}
