// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Start Electron like `bun run dev` for an isolated profile and drive it through
// the DevTools port opened by ATLAS_DEV_CDP_PORT.
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { AZURE_STAND_IN_PORT } from './agent-provider-stubs.ts'
import {
  artifacts,
  bin,
  freePorts,
  home,
  logPath,
  signalGroup,
  spawn,
  stop,
  until,
  withoutAgentClis,
} from './processes.ts'

import type { Page } from 'playwright-core'

/** The Desktop's PATH: a folder holding only the node this run uses, so no agent CLI installed
 *  beside it on this computer is found and run in place of a fixture (#5599). */
function fixturePath(): string {
  const node = (process.env.PATH ?? '')
    .split(delimiter)
    .map((dir) => join(dir, 'node'))
    .find((file) => existsSync(file))

  if (!node) throw new Error('No node on PATH')
  mkdirSync(bin, { recursive: true })
  rmSync(join(bin, 'node'), { force: true })
  symlinkSync(realpathSync(node), join(bin, 'node'))

  return withoutAgentClis([bin, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(delimiter))
}

const DESKTOP_DIR = resolve(import.meta.dirname, '../../apps/desktop')
// Run straight from the app's own packages, which need nothing on PATH but node.
const BIN = join(DESKTOP_DIR, 'node_modules', '.bin')
let localRenderer: string | undefined

export async function prepareLocalRenderer(): Promise<string | undefined> {
  if (process.env.CI || process.env.E2E_RENDERER === 'dev') return

  const outDir = join(artifacts, 'desktop-renderer')
  const build = spawn(
    'desktop-build',
    [join(BIN, 'vite'), 'build', '--mode', 'e2e', '--outDir', outDir],
    { cwd: DESKTOP_DIR, env: { NUPHOS_E2E: '1' } },
  )
  const [code] = await once(build, 'exit')

  if (code !== 0) throw new Error(`Desktop renderer build failed; see ${logPath('desktop-build')}`)
  localRenderer = outDir

  return outDir
}

/** `profile` is the app's own data directory; delete it once the app has exited.
 * `traceNextScenario` traces the next scenario, dropping the last one's trace;
 * `close(true)` keeps the failing one as trace.zip (`npx playwright show-trace`). */
export type Desktop = {
  page: Page
  profile: string
  vitePort: number
  /** Whether the window runs off the Vite dev server rather than a compiled renderer. */
  devServer: boolean
  traceNextScenario: () => Promise<void>
  close: (failed?: boolean) => Promise<void>
  /** Hands `url` to the app as the system does on Linux: a second app, which passes it on and quits. */
  openDeepLink: (url: string) => Promise<void>
  /** Quits the app, for one started beside the suite's own. */
  stop: () => Promise<void>
  /** Ends the app at once, as a crash or a power cut does, with nothing left to save. */
  crash: () => Promise<void>
}

/** `name` keeps another app's logs and sign-in apart from the suite's; `env` adds a system proxy, say. */
export async function startDesktop(
  apiUrl: string,
  {
    name = 'desktop',
    env = {},
    suffix,
    vitePort: fixedVitePort,
    built = localRenderer ?? false,
  }: {
    name?: string
    env?: Record<string, string>
    suffix?: string
    vitePort?: number
    /** Use the default build or the renderer compiled to this directory. */
    built?: boolean | string
  } = {},
): Promise<Desktop> {
  const [availableVitePort, cdpPort] = await freePorts(2)
  const vitePort = fixedVitePort ?? availableVitePort
  const signIn = join(artifacts, name === 'desktop' ? 'sign-in' : `sign-in-${name}`)

  mkdirSync(signIn, { recursive: true })

  const profileEnv = {
    HOME: home,
    PATH: fixturePath(),
    ...env,
    NUPHOS_API_URL: apiUrl,
    // Lets the window keep the modules it fetched, so a scenario's reload costs no
    // requests instead of ~2,100 at once (apps/desktop/vite.config.ts).
    NUPHOS_E2E: '1',
    // The app's sign-in files, kept apart from the logs so a run's artifacts carry no token.
    NUPHOS_CLI_CONFIG: join(signIn, 'cli.yaml'),
    // A name of its own gives the app a profile of its own, away from any installed app's.
    ATLAS_DEV_SUFFIX: suffix ?? `e2e-${String(cdpPort)}`,
    // Saving one file from a chat skips the save dialog and lands here.
    NUPHOS_E2E_SAVE_DIR: join(artifacts, 'saved'),
    // Adding an agent installs fixture-claude.mjs, never a vendor's CLI.
    NUPHOS_E2E_AGENT_INSTALLER: resolve(import.meta.dirname, 'fixture-install.sh'),
    // Every Azure OpenAI resource is agent-provider-stubs.ts's, on loopback.
    NUPHOS_E2E_AZURE_ORIGIN: `http://127.0.0.1:${String(AZURE_STAND_IN_PORT)}`,
  }
  const served = ['--port', String(vitePort), '--strictPort']
  const appEnv = { ...profileEnv, ATLAS_DEV_CDP_PORT: String(cdpPort) }

  if (built) {
    const preview = typeof built === 'string' ? [...served, '--outDir', built] : served

    spawn(`${name}-files`, [join(BIN, 'vite'), 'preview', ...preview], {
      cwd: DESKTOP_DIR,
      env: profileEnv,
    })
    await until(
      'the built app to be served',
      async () => (await fetch(`http://localhost:${String(vitePort)}/`)).ok,
    )
  }
  const child = built
    ? spawn(name, [join(BIN, 'electron'), '.', '--no-sandbox'], {
        cwd: DESKTOP_DIR,
        env: { ...appEnv, VITE_DEV_SERVER_URL: `http://localhost:${String(vitePort)}/` },
      })
    : spawn(name, [join(BIN, 'vite'), ...served], { cwd: DESKTOP_DIR, env: appEnv })
  const cdp = `http://127.0.0.1:${String(cdpPort)}`

  await until(
    'Electron to open its DevTools port',
    async () => (await fetch(`${cdp}/json/version`)).ok,
    180_000,
  )
  const profile = /^\[user-data\] using (.+)$/m.exec(readFileSync(logPath(name), 'utf8'))?.[1]

  if (!profile) throw new Error('The app did not report its data directory')
  const browser = await chromium.connectOverCDP(cdp)
  let page: Page | undefined

  await until('the app window', async () => {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().includes(`:${String(vitePort)}`))

    return page
  })
  // A new dev server builds the whole renderer first, which can outlast a 30 s action (#4394).
  await page!.waitForLoadState('load', { timeout: 180_000 })

  const tracing = page!.context().tracing
  let started = false

  return {
    page: page!,
    profile,
    vitePort,
    devServer: !built,
    traceNextScenario: async () => {
      if (started) await tracing.stopChunk()
      else await tracing.start({ screenshots: true, snapshots: true })
      started = true
      await tracing.startChunk()
    },
    close: async (failed) => {
      if (failed && started)
        await tracing.stopChunk({ path: join(artifacts, 'trace.zip') }).catch(() => {})
      await page!.screenshot({ path: join(artifacts, 'last-window.png') }).catch(() => {})
      // Not browser.close(): Electron ignores it, so it waited its full 30 s; stopAll ends the app.
    },
    openDeepLink: async (url) => {
      // The same profile takes the app's single-instance lock, so this one hands `url` over.
      const second = spawn(
        `${name}-deep-link`,
        [join(BIN, 'electron'), '.', '--no-sandbox', url],
        // vite gives the first one VITE_DEV_SERVER_URL, without which it takes the installed app's profile.
        {
          cwd: DESKTOP_DIR,
          env: { ...profileEnv, VITE_DEV_SERVER_URL: `http://localhost:${String(vitePort)}/` },
        },
      )
      const [code] = await once(second, 'exit', { signal: AbortSignal.timeout(60_000) })

      if (code !== 0) throw new Error(`The second app exited with ${String(code)}`)
    },
    stop: async () => {
      await browser.close().catch(() => {})
      await stop(child)
    },
    crash: async () => {
      signalGroup(child, 'SIGKILL')
      await until('the app to be gone', async () => !signalGroup(child, 0))
      await browser.close().catch(() => {})
    },
  }
}
