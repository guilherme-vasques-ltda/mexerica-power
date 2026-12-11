import type { Session } from 'electron'

/** The origin project's servers, in Electron's URL pattern form. */
export const ORIGIN_HOST_PATTERNS = [
  '*://nuphos.ai/*',
  '*://*.nuphos.ai/*',
  '*://mexerica.app/*',
  '*://*.mexerica.app/*',
]

/**
 * The app's own pages never reach the origin project's servers: an image, a fetch, or a
 * redirect from an allowed address is cancelled before it leaves. The in-app browser keeps
 * its own sessions, where the person chooses what to open.
 */
export function blockOriginHost(target: Pick<Session, 'webRequest'>): void {
  target.webRequest.onBeforeRequest({ urls: ORIGIN_HOST_PATTERNS }, (_details, callback) =>
    callback({ cancel: true }),
  )
}
