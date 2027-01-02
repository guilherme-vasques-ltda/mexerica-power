// Mexerica: what opencode-move-installed.ts does on screen to move to OpenCode 2.
import { shot } from './pi-installed-app.ts'

import type { Open } from './wikis-app-open.ts'

const MOVE = 'Move to OpenCode 2'

export function moveScreen(app: () => Open, title: string, round: string) {
  const button = () => app().page.getByRole('button', { name: MOVE, exact: true })

  return {
    button,
    async opened() {
      const { page } = app()
      const back = page.getByRole('button', { name: 'Back to app' })

      if (await back.isVisible()) await back.click()
      await page.getByRole('tab', { name: /^Jobs/ }).click()
      await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
      await page.getByRole('textbox', { name: 'Message' }).waitFor()
    },
    /** How long the open chat still says why nothing can be sent, as right after the app opens. */
    async canSend() {
      const from = Date.now()

      await app()
        .page.getByRole('button', { name: /^Send \(/ })
        .first()
        .waitFor({ state: 'hidden', timeout: 60_000 })

      return Date.now() - from
    },
    async settings() {
      const { page, email } = app()

      await page.getByRole('button', { name: email, exact: true }).click()
      await page.getByRole('menuitem', { name: /^Settings/ }).click()
      await page.getByRole('searchbox', { name: 'Search settings' }).fill('AI for Agents')
      await page.keyboard.press('Enter')
      await button().first().waitFor({ timeout: 90_000 })
    },
    async agree() {
      await button().first().click()
      const dialog = app().page.getByRole('alertdialog')

      await dialog.waitFor()
      await shot(app().page, `${round}-warning`)
      await dialog.getByRole('button', { name: MOVE, exact: true }).click()
    },
    async done() {
      await app()
        .page.getByText('This computer now uses OpenCode 2')
        .first()
        .waitFor({ timeout: 6 * 60_000 })
      await shot(app().page, `${round}-moved`)
    },
  }
}
