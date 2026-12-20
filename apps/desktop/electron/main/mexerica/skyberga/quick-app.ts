// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds an installed macOS app by its exact name and opens it by bundle id for Skyberga Quick.
// Never runs a shell: names only select an existing `.app` folder, and the launch takes a checked id.
import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { isSensitiveApp } from '../../../mexerica/cua-sensitive-apps.ts'
import { isOwnApp } from '../../../mexerica/own-desktop.ts'

import { bank, matchesProtectedApp, normalize, systemApps } from './surface-policy.ts'

import type { ResolvedQuickApp } from './quick-runner-types.ts'

type Run = (file: string, args: readonly string[]) => Promise<string>

type Options = {
  protectedApps: () => readonly string[]
  platform?: NodeJS.Platform
  folders?: readonly string[]
  list?: (folder: string) => Promise<readonly string[]>
  run?: Run
}

const APP_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .&+'-]{0,79}$/u
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/

const runFile: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', timeout: 1500, maxBuffer: 4096, env: { PATH: '/usr/bin:/bin' } },
      (error, stdout) =>
        error ? reject(new Error('App helper failed', { cause: error })) : resolve(stdout),
    )
  })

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

  async function find(key: string) {
    for (const folder of options.folders ?? appFolders()) {
      const entries = await list(folder).catch(() => [])
      const entry = entries.find(
        (item) => item.toLowerCase().endsWith('.app') && normalize(item.slice(0, -4)) === key,
      )

      if (entry) return { folder, entry }
    }

    return null
  }

  return {
    async resolve(name: string): Promise<ResolvedQuickApp | null> {
      const wanted = name.trim()

      if (platform !== 'darwin' || !APP_NAME.test(wanted)) return null
      const key = normalize(wanted.replace(/\.app$/i, ''))
      const found = key ? await find(key) : null

      if (!found) return null
      let bundleId: string

      try {
        bundleId = (
          await run('/usr/bin/plutil', [
            '-extract',
            'CFBundleIdentifier',
            'raw',
            '-o',
            '-',
            join(found.folder, found.entry, 'Contents', 'Info.plist'),
          ])
        ).trim()
      } catch {
        return null
      }
      if (!BUNDLE_ID.test(bundleId)) return null
      const appName = found.entry.slice(0, -4)

      return {
        name: appName,
        bundleId,
        sensitive:
          matchesProtectedApp([...systemApps, ...options.protectedApps()], { bundleId, appName }) ||
          isSensitiveApp({ bundleId, name: appName }) ||
          bank.test(normalize(appName)),
        ownApp: isOwnApp({ bundleId, name: appName }),
      }
    },
    /** An app named by bundle id; opening it fails later when it is not installed. */
    resolveBundle(bundleId: string): ResolvedQuickApp | null {
      if (platform !== 'darwin' || !BUNDLE_ID.test(bundleId) || !bundleId.includes('.')) return null

      return {
        name: bundleId,
        bundleId,
        sensitive:
          matchesProtectedApp([...systemApps, ...options.protectedApps()], {
            bundleId,
            appName: bundleId,
          }) || isSensitiveApp({ bundleId, name: bundleId }),
        ownApp: isOwnApp({ bundleId }),
      }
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
      await run('/usr/bin/open', ['-b', app.bundleId])
    },
  }
}
