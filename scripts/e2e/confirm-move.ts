// Answers the question the app asks before a conversation moves to another computer.
import type { Locator, Page } from 'playwright-core'

/** Presses Move when the app first asks, listing what works on the destination. `moved` is what
 *  shows that the conversation is there. */
export async function confirmMove(page: Page, moved: Locator) {
  const move = page
    .locator('button')
    .filter({ hasText: /^Move$/ })
    .filter({ visible: true })
    .last()

  await moved.or(move).filter({ visible: true }).first().waitFor()
  if (await move.isVisible()) await move.click()
  await moved.waitFor()
}
