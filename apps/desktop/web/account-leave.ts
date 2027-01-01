// Stands in for electron/main/account-leave.ts: there is one window, and it is this page.
import { authSession } from '../electron/auth-session.ts'

export const nextReload = () => ({ reloaded: Promise.resolve(), cancel: () => undefined })
export const mayLeaveAccount = () =>
  Promise.resolve(dispatchEvent(new Event('beforeunload', { cancelable: true })))
export const reloadWindows = () => location.reload()

authSession.subscribe((next, prev) => {
  if (prev.token && !next.token) setTimeout(reloadWindows, 300)
})
