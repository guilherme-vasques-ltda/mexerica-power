// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { isQuickShortcut } from './quick-input.ts'
import { destructive } from './surface-policy.ts'
import type { Surface } from './safety-gate.ts'

export function isExecutionPage(value: unknown): boolean {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const { protocol, hostname } = new URL(value)

  return (
    (protocol === 'http:' || protocol === 'https:') &&
    hostname.replace(/\.$/u, '') === 'colab.research.google.com'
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
