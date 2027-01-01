// The released Desktop, unmodified, while the server is swapped behind the local proxy (MEP-2656).
// E2E_OLD_DESKTOP points to the executable of an extracted official Linux AppImage. With E2E_BOX
// the Agent runs on a Box.
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from 'playwright-core'

import { awaitBox } from './box-host.ts'
import { BOT, prepareBot, runSwaps } from './live-swap-app.ts'
import { artifacts, freePorts, spawn, stopAll, until } from './processes.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { startStack } from './stack.ts'
import { sleep } from './swap-steps.ts'
import { send } from './ui.ts'

const binary = process.env.E2E_OLD_DESKTOP

if (!binary) throw new Error('Set E2E_OLD_DESKTOP to the official extracted Desktop executable')
let failed: boolean

try {
  const startBox = process.env.E2E_BOX ? awaitBox() : undefined
  const stack = await startStack({
    redis: true,
    proxy: true,
    boxes: !!startBox,
    freeBox: !!startBox,
  })
  const [port] = await freePorts(1)
  const profile = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))
  const bundle = join(artifacts, 'empty-local-bundle')

  // The app's own smoke mode, on a throwaway profile: without it the installed app takes no debugger.
  for (const dir of ['home', 'app-data/Mexerica', 'session-data'])
    mkdirSync(join(profile, dir), { recursive: true, mode: 0o700 })
  mkdirSync(bundle, { recursive: true })
  spawn(
    'released-desktop',
    [
      binary,
      '--no-sandbox',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${join(profile, 'app-data/Mexerica')}`,
    ],
    {
      env: {
        NUPHOS_E2E: '1',
        MEXERICA_SMOKE_HOME: profile,
        NUPHOS_API_URL: stack.apiUrl,
        NUPHOS_CLI_CONFIG: join(profile, 'cli.yaml'),
        NUPHOS_LOCAL_RUNTIME_DIR: bundle,
        // Where the app keeps what it writes offline: the key store of this session.
        DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS ?? '',
      },
    },
  )
  const cdp = `http://127.0.0.1:${port}`

  await until('the app', async () => (await fetch(`${cdp}/json/version`)).ok, 90_000)
  const browser = await chromium.connectOverCDP(cdp)
  const window = () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app://./index.html'))

  await until('the app window', async () => window(), 60_000)
  const page = window()!
  const shot = (name: string) => page.screenshot({ path: join(artifacts, `${name}.png`) })

  try {
    page.setDefaultTimeout(30_000)
    await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
    await page.reload()
    await signInScenarios[1]!.run(page, stack)
    // After sign-in, which takes the next computer to connect for the app's own.
    const sessionId = await prepareBot(stack, await startBox?.(stack))

    await page.getByRole('tab', { name: /^Conversations/ }).click()
    await page.locator('[data-sidebar-row]').filter({ hasText: BOT }).first().click()
    await page.locator(`[aria-placeholder="Message ${BOT}"]`).waitFor()
    const box = page.getByRole('textbox', { name: 'Message' })
    const card = page
      .getByRole('button', { name: 'Approve once', exact: true })
      .filter({ visible: true })
      .first()

    failed = !(await runSwaps(stack, sessionId, {
      shot,
      count: (text) => page.getByRole('paragraph').filter({ hasText: text, visible: true }).count(),
      approve: () =>
        card.click({ timeout: 1_000 }).then(
          () => true,
          () => false,
        ),
      send: async (text, marker) => {
        await send(page, text)
        // Like a person: while the text is still in the box, Enter goes again.
        for (let resent = 0; resent < 20; resent++) {
          await sleep(1_500)
          if (!(await box.innerText()).includes(marker)) return resent
          await shot(`refused-${marker.slice(-3)}`)
          await box.press('Enter')
        }
        throw new Error(`${marker} never left the box`)
      },
    }))
  } finally {
    await shot('last')
  }
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
