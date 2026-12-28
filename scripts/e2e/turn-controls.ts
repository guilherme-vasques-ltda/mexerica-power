import type { Page } from 'playwright-core'

export async function dismissApprovalNotice(page: Page) {
  const notice = page.locator('.t-toast').filter({
    has: page.getByText('Actions are now approved automatically', { exact: true }),
  })

  if (await notice.isVisible()) {
    await notice.getByLabel('Dismiss', { exact: true }).click()
    await notice.waitFor({ state: 'hidden' })
  }
}

export async function stopTurn(page: Page) {
  const stop = page.getByRole('button', { name: 'Stop', exact: true }).filter({ visible: true })

  await stop.waitFor()
  await dismissApprovalNotice(page)
  await stop.click()
}
