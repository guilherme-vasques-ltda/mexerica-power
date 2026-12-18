// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Mexerica itself is never a target for an agent: its windows, helpers, cards and web pages
// are where the person approves things, so no Computer Use path may read or drive them.
import { appNameFromPath, normalizeAppName } from './cua-sensitive-apps.ts'

import type { AppIdentity } from './cua-sensitive-apps.ts'

const desktopBundleId = 'computer.mexerica.desktop'
const productName = 'Mexerica'
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** Browsers, whose window title is the page's, so a page of ours can be told by it. */
export const BROWSER_APPS = [
  /chrome|chromium|safari|firefox|edge|brave|vivaldi|opera|\barc\b|orion|nuphos|mexerica/i,
  /duckduckgo|torbrowser|\btor browser\b|thebrowser\.dia|\bdia\b|\bcomet\b|librewolf|waterfox|zen[.-]browser/i,
]

let ownProcesses: () => Iterable<number> = () => []

/** The main process registers every process it runs (renderers, GPU, utilities) once ready. */
export function registerOwnProcesses(source: () => Iterable<number>): void {
  ownProcesses = source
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

/** The addresses the app serves its own pages from: only the dev server; a release uses app://. */
function ownOrigins(): string[] {
  const dev = process.env.VITE_DEV_SERVER_URL

  return dev ? [dev] : []
}

function isOwnOrigin(url: string, origins: readonly string[]): boolean {
  try {
    const page = new URL(url)

    return origins.some((value) => {
      const own = new URL(value)

      if (page.protocol !== own.protocol || page.port !== own.port) return false

      return (
        page.hostname === own.hostname ||
        (LOOPBACK.has(page.hostname) && LOOPBACK.has(own.hostname))
      )
    })
  } catch {
    return false
  }
}

/**
 * A page of ours open in a browser: its title starts with the product name as the app writes it,
 * or its address is one the app serves. A browser extension that rewrites titles can hide a page
 * from the title check, so the address wins whenever the browser reports it.
 */
export function isOwnWebPage(
  page: { title?: string; url?: string },
  origins: readonly string[] = ownOrigins(),
): boolean {
  if (page.url && isOwnOrigin(page.url, origins)) return true
  const title = page.title?.trim() ?? ''

  return title.startsWith(productName) && !/[\p{L}\p{N}_]/u.test(title.charAt(productName.length))
}

/** A window of the app, or a browser window showing one of its pages. */
export function isOwnSurface(surface: {
  appPid: number
  bundleId: string
  appName: string
  windowTitle: string
}): boolean {
  const app = { pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }

  return isOwnApp(app) || (isBrowserApp(app) && isOwnWebPage({ title: surface.windowTitle }))
}
