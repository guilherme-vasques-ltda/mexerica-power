import type { Page } from 'playwright-core'

/** The button that opens the list of AIs: the new conversation's chip or, in an open one, the
 *  model picker's "Switch AI" row. */
export async function aiListOpener(page: Page) {
  const chip = page.getByRole('button', { name: /^AI:/ })
  const runsOn = page.getByRole('button', { name: /^Runs on / })

  await chip.or(runsOn).first().waitFor()
  if (await chip.isVisible()) return chip

  return {
    click: async () => {
      await page.getByRole('button', { name: /^Model settings/ }).click()
      await page.getByRole('button', { name: 'Switch AI' }).last().click()
    },
  }
}
