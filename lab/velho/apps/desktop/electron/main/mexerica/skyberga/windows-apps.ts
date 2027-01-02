// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds an app of the Windows Start menu by the name it shows there, and opens it by the id the
// menu itself gave. Two different matches open nothing. Names never reach a shell.
import { execFile } from 'node:child_process'

import { isSensitiveApp } from '../../../mexerica/cua-sensitive-apps.ts'
import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { appFileNames, nameKey } from './open-names.ts'
import { createQuickApps } from './quick-app.ts'
import { bank, matchesProtectedApp, normalize, systemApps } from './surface-policy.ts'
import { nativeHelper } from './windows.ts'

import type { ResolvedQuickApp } from './quick-runner-types.ts'

type StartApp = { name: string; id: string; file: string }
type Run = (args: readonly string[]) => Promise<string>
type Options = { protectedApps: () => readonly string[]; run: Run }

/** Settings and Windows Security, whatever name the menu shows for them. */
const SYSTEM_IDS = /immersivecontrolpanel|sechealthui|credentialmanager/i
const KEEP_MS = 60_000

const helper =
  (executable: string): Run =>
  (args) =>
    new Promise((resolve, reject) => {
      execFile(
        executable,
        args,
        { encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024 },
        (error, out) =>
          error ? reject(new Error('App helper failed', { cause: error })) : resolve(out),
      )
    })

const isStartApp = (value: unknown): value is StartApp => {
  const app = value as StartApp | null

  return [app?.name, app?.id, app?.file].every((field) => typeof field === 'string') && !!app?.id
}

export function createWindowsApps({ protectedApps, run }: Options) {
  let known: { apps: StartApp[]; until: number } | undefined

  async function installed() {
    if (known && performance.now() < known.until) return known.apps
    const found: unknown = JSON.parse(await run(['--apps']))
    const apps = Array.isArray(found) ? found.filter(isStartApp) : []

    known = { apps, until: performance.now() + KEEP_MS }

    return apps
  }
  const bundleOf = ({ file, id }: StartApp) => file || id

  async function find(name: string) {
    const apps = await installed().catch(() => [])
    const named = apps.filter((app) => nameKey(app.name) === nameKey(name))

    if (named.length) return named
    const files = new Set(appFileNames(name).map(nameKey))

    return apps.filter((app) => files.has(nameKey(app.name)))
  }
  function identify(app: StartApp): ResolvedQuickApp {
    const { name } = app
    const bundleId = bundleOf(app)

    return {
      name,
      bundleId,
      sensitive:
        SYSTEM_IDS.test(app.id) ||
        matchesProtectedApp([...systemApps, ...protectedApps()], { bundleId, appName: name }) ||
        isSensitiveApp({ bundleId, name }) ||
        isSensitiveApp({ name: app.file }) ||
        bank.test(normalize(name)),
      ownApp: isOwnApp({ bundleId, name }),
    }
  }
  const same = async (app: ResolvedQuickApp) =>
    (await installed()).find((one) => one.name === app.name && bundleOf(one) === app.bundleId)

  return {
    async resolve(name: string): Promise<ResolvedQuickApp | 'ambiguous' | null> {
      const [app, other] = await find(name.normalize('NFC').trim())

      if (other) return 'ambiguous'

      return app ? identify(app) : null
    },
    async resolveBundle(bundleId: string): Promise<ResolvedQuickApp | 'ambiguous' | null> {
      const apps = (await installed().catch(() => [])).filter(
        (one) => bundleOf(one).toLowerCase() === bundleId.toLowerCase(),
      )

      if (apps.length > 1) return 'ambiguous'

      return apps[0] ? identify(apps[0]) : null
    },
    async running(app: ResolvedQuickApp): Promise<boolean> {
      const found = await same(app)

      return (
        !!found &&
        run(['--running', found.file, found.name]).then(
          () => true,
          () => false,
        )
      )
    },
    async open(app: ResolvedQuickApp): Promise<void> {
      const found = app.sensitive || app.ownApp ? undefined : await same(app)

      if (!found) throw new Error('App cannot be opened')
      await run(['--open', found.id, found.file, found.name])
    },
  }
}

/** The apps of this computer, however it lists them. */
export const desktopApps = (root: string, protectedApps: () => readonly string[]) =>
  process.platform === 'win32'
    ? createWindowsApps({ protectedApps, run: helper(nativeHelper(root, 'guard')) })
    : createQuickApps({ protectedApps })
