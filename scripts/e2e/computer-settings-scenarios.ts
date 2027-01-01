// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// This computer's own settings live in its card's Settings…, now that Settings has no Local
// runtime page: Open Mexerica at login, Prevent Mac auto-sleep and the workspace folder.
import { existsSync, readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'

import { artifacts, until } from './processes.ts'
import { openComputers, shootBothThemes } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

const SLEEP = 'Prevent Mac auto-sleep'
// The e2e backend is self-hosted, and updates follow the default server only.
const NO_CHECKS =
  'This app uses its own server, so it does not look for updates. Download new versions from the Mexerica site.'
const POWER = 'Only while connected to power'

async function openSettings(page: Page) {
  await openComputers(page)
  await page.getByRole('button', { name: `Manage ${hostname()}` }).click()
  await page.getByRole('menuitem', { name: 'Settings…' }).click()
  await page.getByRole('switch', { name: 'Install updates automatically' }).waitFor()
}

/** This computer's Updates, through the account menu. */
async function openUpdates(page: Page, email: string) {
  await page.getByRole('button', { name: email, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Help', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Check for updates' }).click()

  return page.getByRole('dialog', { name: 'Updates', exact: true })
}

async function close(page: Page) {
  await page
    .getByRole('dialog', { name: 'Computer settings', exact: true })
    .getByRole('button', { name: 'Done', exact: true })
    .click()
  await page.getByText('Back to app', { exact: true }).click()
}

export const computerSettingsScenarios: Scenario[] = [
  {
    // With a self-hosted backend Updates says the app does not look for updates and offers the
    // download, rather than a check that would do nothing (#6820).
    name: "this computer's Updates offers the download with a self-hosted backend, not a check that does nothing",
    run: async (page, stack) => {
      const updates = await openUpdates(page, stack.email)

      await updates.getByText(NO_CHECKS, { exact: true }).waitFor({ timeout: 10_000 })
      await updates.getByRole('button', { name: 'Download installer', exact: true }).waitFor()
      if ((await updates.getByRole('button', { name: 'Check for updates' }).count()) > 0)
        throw new Error('Updates offers a check that does nothing with this server')
      await shootBothThemes(page, 'updates-self-hosted')
      await page.keyboard.press('Escape')
      await updates.waitFor({ state: 'hidden' })
    },
  },
  {
    name: "this computer's Settings… reads, changes and keeps its sleep setting, and shows its workspace",
    run: async (page, _stack, desktop) => {
      const state = await page.evaluate(() => window.api.localRuntimeGetState())
      const login = await page.evaluate(() => window.api.appGetLoginItem())

      await openSettings(page)
      // Each setting shows where its computer supports it: login items need a packaged app.
      if ((await page.getByText('Open Mexerica at login').count()) !== (login.supported ? 1 : 0))
        throw new Error(
          `Open Mexerica at login shown though supported is ${String(login.supported)}`,
        )
      if (state.workspace)
        await page.getByText(state.workspace, { exact: true }).waitFor({ timeout: 10_000 })
      const sleep = state.sleepPrevention

      if (!sleep?.supported) {
        if ((await page.getByRole('combobox', { name: SLEEP }).count()) > 0)
          throw new Error('The sleep setting is shown on a computer that cannot keep it')
        console.log('SKIP sleep prevention is macOS only')
        await close(page)

        return
      }
      const file = join(desktop!.profile, 'sleep-prevention.json')
      const kept = () =>
        existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as typeof sleep) : undefined
      const mode = sleep.mode === 'host' ? 'tasks' : 'host'
      const name = { host: 'While signed in to Mexerica', tasks: 'While local jobs are running' }

      try {
        await page.getByRole('combobox', { name: SLEEP }).click()
        await page.getByRole('option', { name: name[mode] }).click()
        await until(`sleep-prevention.json to say ${mode}`, async () => kept()?.mode === mode)
        await page.getByRole('switch', { name: POWER }).click()
        await until(
          'sleep-prevention.json to keep the power switch',
          async () => kept()?.onlyOnAC === !sleep.onlyOnAC,
        )
        await page.waitForTimeout(500)
        await page.screenshot({ path: join(artifacts, 'computer-settings-this-computer.png') })
        await close(page)

        // Reopened after a reload, the dialog reads what the computer kept.
        await page.reload()
        await openSettings(page)
        await page
          .getByRole('combobox', { name: SLEEP })
          .filter({ hasText: name[mode] })
          .waitFor({ timeout: 10_000 })
        const power = await page.getByRole('switch', { name: POWER }).getAttribute('aria-checked')

        if (power !== String(!sleep.onlyOnAC)) throw new Error(`The power switch reads ${power}`)
        await close(page)
      } finally {
        await page.evaluate(
          ({ mode, onlyOnAC }) => window.api.localRuntimeSetSleepPreferences({ mode, onlyOnAC }),
          { mode: sleep.mode, onlyOnAC: sleep.onlyOnAC },
        )
      }
    },
  },
]
