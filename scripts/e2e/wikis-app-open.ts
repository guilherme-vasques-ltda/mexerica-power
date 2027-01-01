// Opens the installed Desktop on a throwaway profile, for wikis-app.ts.
import { execFileSync, spawn } from 'node:child_process'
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
    if (process.platform === 'win32') diagnose(out, account)
    const how = child.exitCode === null ? 'still runs' : `ended with ${String(child.exitCode)}`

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

// Proof branch only: what the installed app is doing when it does not answer.
function diagnose(out: string, account: Account) {
  const script = `
    Get-Process Mexerica -ErrorAction SilentlyContinue | Format-Table Id, Responding, MainWindowTitle, CPU, StartTime -AutoSize | Out-String -Width 200
    Get-CimInstance Win32_Process -Filter "name='Mexerica.exe'" | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" }
    $ids = (Get-Process Mexerica -ErrorAction SilentlyContinue).Id
    Get-NetTCPConnection -State Listen | Where-Object { $ids -contains $_.OwningProcess -or $_.LocalPort -eq ${String(account.port)} } | Format-Table LocalAddress, LocalPort, OwningProcess | Out-String
    netsh int ipv4 show excludedportrange protocol=tcp
    Get-ChildItem env: | Where-Object { $_.Name -match 'ELECTRON|NODE|CHROME|APPDATA|USERPROFILE|HOME|MEXERICA|NUPHOS' } | ForEach-Object { "$($_.Name)=$($_.Value)" }
    Get-ChildItem -Recurse -Depth 3 '${account.root}' | Select-Object -ExpandProperty FullName
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $i.Save('${out}/desktop.png')`

  try {
    console.log(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }))
  } catch (error) {
    console.log(String(error))
  }
}
