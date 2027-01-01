// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds an installed macOS app by its file name, the name macOS shows in the person's language or a
// reviewed nickname, and opens it by bundle id for Skyberga Quick. Two different matches open nothing,
// nor does an app whose name on the screen nobody could read: it may be a protected one.
// Never runs a shell: names only select an existing `.app` folder, and the launch takes a checked id.
import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

import { isSensitiveApp } from '../../../mexerica/cua-sensitive-apps.ts'
import { isOwnApp } from '../../../mexerica/own-desktop.ts'

import { appFileNames, nameKey } from './open-names.ts'
import { bank, matchesProtectedApp, normalize, systemApps } from './surface-policy.ts'

import type { ResolvedQuickApp } from './quick-runner-types.ts'

type Run = (file: string, args: readonly string[], timeout?: number) => Promise<string>

type Options = {
  protectedApps: () => readonly string[]
  platform?: NodeJS.Platform
  folders?: readonly string[]
  list?: (folder: string) => Promise<readonly string[]>
  run?: Run
}

const APP_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .&+'-]{0,79}$/u
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/

/** The names Finder shows for the paths it receives, in the same order. */
const SHOWN_NAMES = `function run(paths) {
  ObjC.import('Foundation')
  const files = $.NSFileManager.defaultManager
  return JSON.stringify(paths.map((path) => ObjC.unwrap(files.displayNameAtPath(path))))
}`

/** The app macOS opens for a bundle id, as its path and the name Finder shows, or null. */
const APP_OF_ID = `function run([id]) {
  ObjC.import('AppKit')
  const url = $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(id)
  if (url.isNil()) return 'null'
  const files = $.NSFileManager.defaultManager
  return JSON.stringify([url.path, files.displayNameAtPath(url.path)].map(ObjC.unwrap))
}`

/** `shown` is missing when macOS did not say it. */
type InstalledApp = { path: string; name: string; shown?: string }
type BundleInfo = [id: string, displayName: string, bundleName: string]

const withoutSuffix = (name: string) => name.replace(/\.app$/i, '')
const contentsPlist = (path: string) => join(path, 'Contents', 'Info.plist')

/** `open` refuses at once, but answers "opened" only when the app finishes starting. */
const OPEN_TIMEOUT_MS = 3000

const runFile: Run = (file, args, timeout = 1500) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', timeout, maxBuffer: 256 * 1024, env: { PATH: '/usr/bin:/bin' } },
      (error, stdout) =>
        error ? reject(new Error('App helper failed', { cause: error })) : resolve(stdout),
    )
  })

const timedOut = (error: unknown) =>
  error instanceof Error && (error.cause as { killed?: boolean } | undefined)?.killed === true

/** Finder is an app like the others for the person, but lives apart from them. */
const FINDER = { path: '/System/Library/CoreServices/Finder.app', name: 'Finder' }

const appFolders = () => [
  '/Applications',
  '/Applications/Utilities',
  '/System/Applications',
  '/System/Applications/Utilities',
  join(homedir(), 'Applications'),
]

export function createQuickApps(options: Options) {
  const platform = options.platform ?? process.platform
  const list = options.list ?? ((folder: string) => readdir(folder))
  const run = options.run ?? runFile

  let shown: { paths: string; names: readonly string[] } | undefined

  async function shownNames(paths: readonly string[]) {
    const key = paths.join('\n')

    if (shown?.paths === key) return shown.names
    try {
      const names: unknown = JSON.parse(
        await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SHOWN_NAMES, ...paths]),
      )

      if (!Array.isArray(names) || names.length !== paths.length) return []
      shown = { paths: key, names: names.map((name) => withoutSuffix(String(name))) }

      return shown.names
    } catch {
      return []
    }
  }

  async function installed(): Promise<InstalledApp[]> {
    const folders = options.folders ?? appFolders()
    const found = await Promise.all(
      folders.map(async (folder) =>
        (await list(folder).catch(() => []))
          .filter((entry) => entry.toLowerCase().endsWith('.app'))
          .map((entry) => ({ path: join(folder, entry), name: withoutSuffix(entry) })),
      ),
    )
    const apps = [...found.flat(), ...(options.folders ? [] : [FINDER])]
    const names = apps.length ? await shownNames(apps.map(({ path }) => path)) : []

    return apps.map((app, index) => ({ ...app, shown: names[index] }))
  }

  /** The name itself decides; a nickname counts only when no app has that name. */
  async function find(name: string): Promise<InstalledApp[]> {
    const apps = await installed()
    const key = nameKey(name)
    const named = apps.filter(({ name: file, shown = file }) =>
      [file, shown].some((of) => nameKey(of) === key),
    )

    if (named.length) return named
    const files = new Set(appFileNames(name).map(nameKey))

    return apps.filter((app) => files.has(nameKey(app.name)))
  }

  async function infoOf(
    plist: string,
    key: 'CFBundleIdentifier' | 'CFBundleDisplayName' | 'CFBundleName',
  ) {
    const value = await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]).catch(
      () => '',
    )

    return value.trim()
  }

  async function bundleInfo(plist: string): Promise<BundleInfo> {
    return Promise.all([
      infoOf(plist, 'CFBundleIdentifier'),
      infoOf(plist, 'CFBundleDisplayName'),
      infoOf(plist, 'CFBundleName'),
    ])
  }

  /** Null when no app has this bundle id; throws when macOS does not answer. */
  async function locate(bundleId: string): Promise<InstalledApp | null> {
    const found: unknown = JSON.parse(
      await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', APP_OF_ID, bundleId]),
    )

    if (found === null) return null
    if (!Array.isArray(found) || !found.every((one) => one && typeof one === 'string'))
      throw new Error('App not located')
    const [path, shown] = found as [string, string]

    return { path, name: withoutSuffix(basename(path)), shown: withoutSuffix(shown) }
  }

  /** What is known of one app, or `ambiguous` when nobody could tell its name on the screen. */
  function identify(
    [bundleId, declared, bundleName]: BundleInfo,
    app: Omit<InstalledApp, 'path'>,
  ): ResolvedQuickApp | null {
    // A renamed app keeps the name it says of itself, which macOS then no longer shows.
    const names = [app.name, app.shown ?? '', declared, bundleName]

    const said = app.shown ?? declared
    const shown = said || app.name
    const protectedApps = [...systemApps, ...options.protectedApps()]
    const found = {
      name: app.name,
      ...(shown === app.name ? {} : { shown }),
      ...(!declared || declared === app.name || declared === shown ? {} : { declared }),
      ...(!bundleName || [app.name, shown, declared].includes(bundleName) ? {} : { bundleName }),
      bundleId,
      sensitive: names.some(
        (appName) =>
          matchesProtectedApp(protectedApps, { bundleId, appName }) ||
          isSensitiveApp({ bundleId, name: appName }) ||
          bank.test(normalize(appName)),
      ),
      ownApp: names.some((name) => isOwnApp({ bundleId, name })),
    }
    const known = said || found.sensitive || found.ownApp || bundleId.startsWith('com.apple.')

    return known ? found : null
  }

  return {
    /** `ambiguous` when the name fits two apps, or one that cannot be told: nothing is guessed. */
    async resolve(name: string): Promise<ResolvedQuickApp | 'ambiguous' | null> {
      const wanted = withoutSuffix(name.normalize('NFC').trim())

      if (platform !== 'darwin' || !APP_NAME.test(wanted)) return null
      const [app, ...others] = await find(wanted)

      if (!app) return null
      const plist = contentsPlist(app.path)
      const checked = others.length ? await infoOf(plist, 'CFBundleIdentifier') : null

      if (checked !== null && !BUNDLE_ID.test(checked)) return 'ambiguous'
      for (const other of others) {
        if ((await infoOf(contentsPlist(other.path), 'CFBundleIdentifier')) !== checked)
          return 'ambiguous'
      }
      const info = await bundleInfo(plist)

      if (!BUNDLE_ID.test(info[0]) || (checked !== null && info[0] !== checked)) return 'ambiguous'

      return identify(info, app) ?? 'ambiguous'
    },
    /** An app named by bundle id, held to the same names as one asked for by name. */
    async resolveBundle(bundleId: string): Promise<ResolvedQuickApp | 'ambiguous' | null> {
      if (platform !== 'darwin' || !BUNDLE_ID.test(bundleId) || !bundleId.includes('.')) return null
      const app = await locate(bundleId).catch(() => ({ path: '', name: bundleId }))

      if (!app) return null
      let info: BundleInfo = ['', '', '']

      if (app.path) {
        info = await bundleInfo(contentsPlist(app.path))
        if (!info.some(Boolean)) info = await bundleInfo(join(app.path, 'Info.plist'))
      }
      const [foundId, declared, bundleName] = info

      if (foundId && foundId.toLowerCase() !== bundleId.toLowerCase()) return 'ambiguous'

      return identify([foundId || bundleId, declared, bundleName], app) ?? 'ambiguous'
    },
    async running(app: ResolvedQuickApp): Promise<boolean> {
      if (platform !== 'darwin' || !BUNDLE_ID.test(app.bundleId)) return false
      const found = await run('/usr/bin/lsappinfo', ['find', 'bundleid=' + app.bundleId]).catch(
        () => '',
      )

      return found.trim().length > 0
    },
    async open(app: ResolvedQuickApp): Promise<void> {
      if (platform !== 'darwin' || !BUNDLE_ID.test(app.bundleId) || app.sensitive || app.ownApp)
        throw new Error('App cannot be opened')
      try {
        await run('/usr/bin/open', ['-b', app.bundleId], OPEN_TIMEOUT_MS)
      } catch (error) {
        // Still waiting means macOS accepted the app and it is starting; a refusal exits by itself.
        if (!timedOut(error)) throw error
      }
    },
  }
}
