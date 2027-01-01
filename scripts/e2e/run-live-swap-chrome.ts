// The Chrome extension's side panel while the server is swapped behind the local proxy (MEP-2656).
// E2E_EXTENSION points to an unpacked build; E2E_CHROMIUM to Chromium or Google Chrome.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from 'playwright-core'

import { client } from './binding-access-scenarios.ts'
import { BOT, prepareBot, runSwaps } from './live-swap-app.ts'
import { artifacts, stopAll } from './processes.ts'
import { startStack } from './stack.ts'
import { sleep } from './swap-steps.ts'

const extension = process.env.E2E_EXTENSION
const executablePath = process.env.E2E_CHROMIUM

if (!extension || !executablePath) throw new Error('Set E2E_EXTENSION and E2E_CHROMIUM')
let failed: boolean

try {
  const stack = await startStack({ redis: true, proxy: true })
  const api = client(stack.apiUrl, stack.token)
  const { version } = (await api('GET', '/auth/legal-consent')).body as { version: string }
  const accepted = { version, accepted: true }

  await api('PUT', '/auth/legal-consent', { terms: accepted, privacy: accepted })
  await api('PUT', '/auth/ai-consent', { version: '2026-11-23', accepted: true })
  const sessionId = await prepareBot(stack)
  const { id } = (await api('GET', '/auth/me')).body as { id: string }
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), 'mexerica-chrome-')),
    {
      executablePath,
      headless: false,
      args: [
        '--no-sandbox',
        // Google Chrome takes an unpacked extension by flag only without this.
        '--disable-features=DisableLoadExtensionCommandLineSwitch',
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    },
  )
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const auth = { token: stack.token, serverUrl: stack.apiUrl, user: { id, email: stack.email } }
  const tab = await worker.evaluate(
    async ([signedIn, teamId, bot]) => {
      const { chrome } = globalThis as unknown as {
        chrome: {
          storage: { local: { set: (values: object) => Promise<void> } }
          tabs: { create: (tab: object) => Promise<{ id: number }> }
        }
      }

      await chrome.storage.local.set({
        'mexerica.onboarded': true,
        'mexerica.auth': signedIn,
        'mexerica.settings': { language: 'en', lastTeamId: teamId, lastSessionId: bot },
      })

      return (await chrome.tabs.create({ url: 'about:blank' })).id
    },
    [auth, stack.teamId, sessionId] as const,
  )
  const page = await context.newPage()
  const shot = (name: string) => page.screenshot({ path: join(artifacts, `${name}.png`) })

  page.setDefaultTimeout(30_000)
  page.on('console', (line) => {
    if (line.type() === 'error') console.log(`PANEL ${line.text().slice(0, 200)}`)
  })
  await page.goto(new URL(`panel.html?tab=${String(tab)}`, worker.url()).href)
  try {
    await page.getByRole('button', { name: 'Not now' }).click()
    await page.locator('#btn-conv-picker').click()
    await page.locator('#conv-popover').getByRole('button', { name: BOT }).first().click()
    await page.locator('.conv-picker-label', { hasText: BOT }).waitFor()
    await shot('first')
    const box = page.locator('#composer-input')
    const ready = page.locator('#btn-send[aria-label="Send"]')
    const yes = page.locator('.action-card').getByRole('button', { name: 'Approve', exact: true })

    failed = !(await runSwaps(stack, sessionId, {
      shot,
      // The panel shows the answer of the turn, not the post the Agent makes in its chat.
      count: (text) =>
        page
          .locator('.msg--assistant')
          .filter({ hasText: text.replace('POSTED', 'ACK'), visible: true })
          .count(),
      approve: async () => {
        if (!(await yes.isVisible())) return false
        // The card takes no click in its first half second.
        await sleep(700)

        return yes.click({ timeout: 1_000 }).then(
          () => true,
          () => false,
        )
      },
      send: async (text, marker) => {
        // While a turn runs this button stops it, so the person waits for it to send again.
        await ready.waitFor({ timeout: 120_000 })
        await box.fill(text)
        await box.press('Enter')
        for (let resent = 0; resent < 20; resent++) {
          await sleep(2_500)
          if (!(await box.inputValue()).includes(marker)) return resent
          await shot(`refused-${marker.slice(-3)}`)
          await ready.waitFor({ timeout: 120_000 })
          await box.press('Enter')
        }
        throw new Error(`${marker} never left the box`)
      },
    }))
  } finally {
    await shot('last')
    await context.close()
  }
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
