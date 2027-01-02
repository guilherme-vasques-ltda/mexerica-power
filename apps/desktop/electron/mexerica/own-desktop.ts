// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Mexerica itself is never a target for an agent: its windows, helpers, cards and web pages
// are where the person approves things, so no Computer Use path may read or drive them.
import { appNameFromPath, normalizeAppName } from './cua-sensitive-apps.ts'

import type { AppIdentity } from './cua-sensitive-apps.ts'

const desktopBundleId = 'computer.mexerica.desktop'
const productName = 'Mexerica'
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** Browsers, whose window shows a page this computer cannot always name. */
export const BROWSER_APPS = [
  /chrome|chromium|safari|firefox|edge|brave|vivaldi|opera|\barc\b|orion|nuphos|mexerica/i,
  /duckduckgo|torbrowser|\btor browser\b|thebrowser\.dia|\bdia\b|\bcomet\b|librewolf|waterfox|zen[.-]browser/i,
  /openai\.atlas|chatgpt atlas|\bhelium\b|sigmaos|mullvad ?browser|yandex[.-]browser|^yandex$|floorp/i,
  /^min$|^com\.electron\.min$/i,
]

let ownProcesses: () => Iterable<number> = () => []
let servedOrigins: () => Iterable<string> = () => []

/** The main process registers every process it runs (renderers, GPU, utilities) once ready. */
export function registerOwnProcesses(source: () => Iterable<number>): void {
  ownProcesses = source
}

/** The main process registers the servers whose pages are the app's own (approval pages included). */
export function registerOwnOrigins(source: () => Iterable<string>): void {
  servedOrigins = source
}

function isOwnPid(pid: number | undefined): boolean {
  if (pid === undefined || !Number.isInteger(pid) || pid <= 0) return false
  if (pid === process.pid) return true
  try {
    for (const own of ownProcesses()) if (own === pid) return true
  } catch {
    return false
  }

  return false
}

function isOwnName(value: string | undefined): boolean {
  if (!value) return false
  const name = normalizeAppName(value)
  const product = normalizeAppName(productName)

  return name === product || name.startsWith(`${product} helper`)
}

/** Mexerica's desktop app or one of its processes, told by process, bundle or executable. */
export function isOwnApp(app: AppIdentity & { pid?: number }): boolean {
  const bundle = app.bundleId?.trim().toLowerCase() ?? ''

  return (
    isOwnPid(app.pid) ||
    bundle === desktopBundleId ||
    bundle.startsWith(`${desktopBundleId}.`) ||
    isOwnName(app.name) ||
    isOwnName(app.path && appNameFromPath(app.path))
  )
}

export function isOwnDesktop(pid: number, bundleId: string): boolean {
  return isOwnApp({ pid, bundleId })
}

export function isBrowserApp(app: AppIdentity): boolean {
  const ids = [app.bundleId, app.name, app.path && appNameFromPath(app.path)].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  )

  return ids.some((id) => BROWSER_APPS.some((pattern) => pattern.test(id)))
}

/** Every origin the app's own pages come from: its servers and, in development, its dev server. */
export function ownOrigins(): string[] {
  const values: string[] = []

  try {
    values.push(...servedOrigins())
  } catch {
    // A broken source only drops the extra origins; the page check still fails closed below.
  }
  if (process.env.VITE_DEV_SERVER_URL) values.push(process.env.VITE_DEV_SERVER_URL)

  return [
    ...new Set(values.flatMap((value) => (URL.canParse(value) ? [new URL(value).origin] : []))),
  ]
}

/**
 * A page of the app, told only by its address. A title proves nothing (an extension or the page
 * itself can rewrite it), so an address that is missing or does not parse counts as the app's.
 */
export function isOwnWebPage(url: string | null | undefined, origins = ownOrigins()): boolean {
  if (!url || !URL.canParse(url)) return true
  const page = new URL(url)

  if (page.protocol === 'app:' || page.protocol === 'file:') return true

  return origins.some((value) => {
    if (!URL.canParse(value)) return false
    const own = new URL(value)

    if (page.protocol !== own.protocol || page.port !== own.port) return false

    return (
      page.hostname === own.hostname || (LOOPBACK.has(page.hostname) && LOOPBACK.has(own.hostname))
    )
  })
}

/**
 * A window of the app, or a browser window whose page is not proven to be someone else's. A
 * browser counts as safe only with the address of its page from a trusted source.
 */
export function isOwnSurface(
  surface: { appPid: number; bundleId: string; appName: string },
  pageUrl?: string | null,
): boolean {
  const app = { pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }

  return isOwnApp(app) || (isBrowserApp(app) && isOwnWebPage(pageUrl))
}
