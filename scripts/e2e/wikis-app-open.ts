// Opens the installed Desktop on a throwaway profile, for wikis-app.ts.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, openSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium } from 'playwright-core'

import type { ChildProcess } from 'node:child_process'
import type { Browser, Page } from 'playwright-core'

export type Account = {
  name: string
  email: string
  root: string
  port: number
  /** Keeps the computer's own home: a Mac finds its keychain there. */
  realHome?: boolean
}
export type Open = Account & { page: Page; browser: Browser; child: ChildProcess }

export async function until<T>(what: string, check: () => Promise<T>, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(1000)) {
    const value = await check().catch(() => null)

    if (value) return value
  }
  throw new Error(`never happened: ${what}`)
}

/** app-paths.ts accepts this profile, and the debugging port only comes with it. */
export function profile(): string {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'mexerica-smoke-'))

  // Windows refuses an APPDATA that does not exist, and openApp points it inside the profile.
  const windows = ['home/AppData/Roaming', 'home/AppData/Local']

  for (const folder of [...windows, 'app-data/Mexerica', 'session-data'])
    mkdirSync(join(root, folder), { recursive: true })

  return root
}

export async function openApp(
  executable: string,
  server: string,
  out: string,
  account: Account,
): Promise<Open> {
  const log = openSync(join(out, `app-${account.name}.log`), 'a')
  // The signed-in account is also kept in the home folder, for the CLI; on Windows, in APPDATA.
  const home = join(account.root, 'home')
  // A Linux folder build has no setuid sandbox helper.
  const sandbox = process.platform === 'linux' ? ['--no-sandbox'] : []
  const ownHome = account.realHome
    ? {}
    : {
        HOME: home,
        USERPROFILE: home,
        APPDATA: join(home, 'AppData', 'Roaming'),
        LOCALAPPDATA: join(home, 'AppData', 'Local'),
      }
  const child = spawn(executable, [`--remote-debugging-port=${String(account.port)}`, ...sandbox], {
    env: {
      ...process.env,
      ...ownHome,
      NUPHOS_E2E: '1',
      MEXERICA_SMOKE_HOME: account.root,
      MEXERICA_API_URL: server,
    },
    stdio: ['ignore', log, log],
  })
  const browser = await until(
    'the app to answer',
    () => chromium.connectOverCDP(`http://127.0.0.1:${String(account.port)}`),
    120_000,
  ).catch((error: unknown) => {
    const how = child.exitCode === null ? 'still runs' : `ended with ${String(child.exitCode)}`

    // Left open, it would refuse every later one of the same profile.
    child.kill('SIGKILL')

    throw new Error(`${String(error)}; the app ${how}`)
  })
  const page = await until('the app window', async () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => !candidate.url().startsWith('devtools')),
  )

  page.setDefaultTimeout(40_000)

  return { ...account, page, browser, child }
}

/** Asks the app to close as a person does, then ends it. Whether it closed when asked. */
export async function close(app: Open): Promise<boolean> {
  const gone = new Promise<void>((done) => app.child.once('exit', () => done()))

  // Never answered when a page keeps the app open.
  void app.browser
    .newBrowserCDPSession()
    .then((session) => session.send('Browser.close'))
    .catch(() => {})
  await Promise.race([gone, sleep(20_000)])
  const closed = app.child.exitCode !== null

  if (!closed) app.child.kill()
  await app.browser.close().catch(() => {})
  await sleep(3000)

  return closed
}
