import type { Page } from 'playwright-core'

/** Opens the part of a Settings page that stays behind "Show more options", if it has one. */
export async function showMoreOptions(page: Page) {
  await page.getByRole('button', { name: 'Back to app' }).waitFor()
  await page.waitForTimeout(1_000)
  const more = page.getByRole('button', { name: 'Show more options' }).filter({ visible: true })

  if (await more.count()) await more.first().click()
}
