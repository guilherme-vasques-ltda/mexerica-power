import type { Page } from 'playwright-core'

/** The channel's members, beside the conversation or, in a small window, over it. */
export async function openMembers(page: Page) {
  const side = page.getByRole('complementary', { name: 'In this channel' })
  const toggle = page
    .getByRole('button', { name: /^Who is in the channel/ })
    .filter({ visible: true })

  await toggle.first().waitFor()
  if (!(await side.isVisible())) await toggle.first().click()
  await side.waitFor()

  return side
}
