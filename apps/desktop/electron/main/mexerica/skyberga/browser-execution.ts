// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { isQuickShortcut } from './quick-input.ts'
import { destructive } from './surface-policy.ts'
import type { Surface } from './safety-gate.ts'

// The last form is an IPv4 address of 127.0.0.0/8 mapped into IPv6, as the URL parser writes it.
const LOCAL_HOST =
  /^(?:(?:.*\.)?localhost|127(?:\.\d{1,3}){3}|\[::1\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\])$/u
const EXECUTION_PATH =
  /^\/(?:terminals\/\d+\/?|(?:notebooks|lab\/(?:workspaces\/.+?\/)?tree)\/.+\.ipynb\/?)$/su

/** Without one of these ends the rule cannot match, and a long path would restart it at every step. */
function takesExecution(path: string): boolean {
  return (
    (path.startsWith('/terminals/') || path.endsWith('.ipynb') || path.endsWith('.ipynb/')) &&
    EXECUTION_PATH.test(path)
  )
}

/** Decoded once, with repeated slashes joined and in lower case; a bad escape keeps it as written. */
function readPath(pathname: string): string {
  let path = pathname

  try {
    path = decodeURIComponent(pathname)
  } catch {
    // Not a valid encoding: the path is compared as written.
  }

  return path.replace(/\/{2,}/gu, '/').toLowerCase()
}

/** The same rule the native helpers apply to whole addresses; an origin alone only matches Colab. */
export function isExecutionPage(value: unknown): boolean {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const { protocol, hostname, pathname } = new URL(value)

  if (protocol !== 'http:' && protocol !== 'https:') return false
  const host = hostname.replace(/\.$/u, '')

  // As written or as read: reading a path another way never drops one already refused as written.
  return (
    host === 'colab.research.google.com' ||
    (LOCAL_HOST.test(host) && [pathname, readPath(pathname)].some(takesExecution))
  )
}

export function isExecutionSurface(surface: Surface, page: string | null | undefined): boolean {
  return (
    !!page &&
    (surface.pageTakesExecution === true ||
      isExecutionPage(page) ||
      (Array.isArray(surface.pages) && surface.pages.some(isExecutionPage)))
  )
}

export function blocksBrowserWrite(
  { action, browser }: ActionIntent,
  surface: Surface,
  page: string | null | undefined,
): boolean {
  return (
    (action === 'type_text' ||
      action === 'browser_type' ||
      action === 'click' ||
      action === 'browser_click') &&
    (isExecutionSurface(surface, page) || isExecutionPage(browser?.url))
  )
}

export const browserNavigationKey = (keys: string) => isQuickShortcut(keys) && keys !== 'cmd+z'

export function browserTextRisk(text: string): boolean {
  const prefix = /^\s*javascript:/iu

  return (
    destructive(text) ||
    prefix.test(text.replace(/[\t\r\n]/gu, '')) ||
    text.split(/[\r\n]/u).some((line) => prefix.test(line.replace(/\t/gu, '')))
  )
}
