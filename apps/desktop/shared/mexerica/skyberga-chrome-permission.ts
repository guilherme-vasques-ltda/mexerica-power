export type ChromePageScope = 'selected' | 'all'
export type ChromePagePreference = { enabled: boolean; scope: ChromePageScope }
export type ChromePagePermission = ChromePagePreference & {
  available: boolean
  sites: readonly string[]
  openSite?: string
}

export type ChromePagePermissionChange = ChromePagePreference | { addOpenSite: true }

export type ChromePageSettingsBridge = {
  state: () => Promise<ChromePagePermission | null>
  begin: (scope: ChromePageScope) => Promise<boolean>
  disable: () => Promise<ChromePagePermission | null>
  subscribe: (changed: () => void) => () => void
}

export const CHROME_PAGE_IPC = {
  state: 'skyberga:v2:pages:state',
  begin: 'skyberga:v2:pages:begin',
  disable: 'skyberga:v2:pages:disable',
  changed: 'skyberga:v2:pages:changed',
} as const

function origin(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 255 || !URL.canParse(value)) return false
  const url = new URL(value)

  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value
}

export function readChromePagePermission(raw: unknown): ChromePagePermission | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { available, enabled, scope, sites, openSite } = raw as Partial<ChromePagePermission>

  if (
    typeof available !== 'boolean' ||
    typeof enabled !== 'boolean' ||
    (scope !== 'all' && scope !== 'selected') ||
    !Array.isArray(sites) ||
    sites.length > 300 ||
    !sites.every(origin) ||
    (openSite !== undefined && !origin(openSite))
  )
    return null

  return {
    available,
    enabled: available && enabled,
    scope,
    sites,
    openSite,
  }
}
