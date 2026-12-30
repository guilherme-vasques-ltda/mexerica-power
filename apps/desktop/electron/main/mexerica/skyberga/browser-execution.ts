// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { isQuickShortcut } from './quick-input.ts'
import { destructive } from './surface-policy.ts'
import type { Surface } from './safety-gate.ts'

const LOCAL_HOST = /^(?:(?:.*\.)?localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u
const EXECUTION_PATH =
  /^\/(?:terminals\/\d+\/?|(?:notebooks|lab\/(?:workspaces\/[^/]+\/)?tree)\/[^?#]+\.ipynb\/?)$/u

/** The same rule the native helpers apply to whole addresses; an origin alone only matches Colab. */
export function isExecutionPage(value: unknown): boolean {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const { protocol, hostname, pathname } = new URL(value)

  if (protocol !== 'http:' && protocol !== 'https:') return false
  const host = hostname.replace(/\.$/u, '')

  return (
    host === 'colab.research.google.com' || (LOCAL_HOST.test(host) && EXECUTION_PATH.test(pathname))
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
