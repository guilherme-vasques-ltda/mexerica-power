// A person's first time in the page: an account that did not exist, the terms and the AI notice.
import assert from 'node:assert/strict'
import { join } from 'node:path'

import type { Browser, Page } from 'playwright-core'

/** Calls the page's server refused for not being on its list; an answer of the API has an id. */
export function routesRefused(page: Page) {
  const refused: string[] = []

  page.on('response', (answer) => {
    const { pathname } = new URL(answer.url())

    if (
      answer.status() === 404 &&
      pathname.startsWith('/api/') &&
      !answer.headers()['x-request-id']
    )
      refused.push(`${answer.request().method()} ${pathname}`)
  })

  return refused
}

export async function newAccount(
  browser: Browser,
  signIn: (page: Page, email: string) => Promise<void>,
  photos: string,
) {
  const context = await browser.newContext({ locale: 'pt-BR' })
  const page = await context.newPage()
  const refused = routesRefused(page)
  const notice = page.getByRole('heading', { name: 'Antes de usar agentes de IA' })
  const accept = page.getByRole('button', { name: 'Aceitar e continuar' })

  await signIn(page, `nova-${String(Date.now())}@example.com`)
  await page.getByText('Li e aceito os').click()
  await page.getByText('Li e aceito a Pol').click()
  await accept.click()
  await notice.waitFor()
  await accept.click()
  await notice.waitFor({ state: 'detached' })
  await page.waitForTimeout(3000)
  await page.screenshot({ path: join(photos, 'new-account.png') })
  await page.reload()
  await page.waitForTimeout(5000)
  assert.equal(await notice.count(), 0, 'the AI notice is answered once')
  assert.deepEqual(refused, [], 'the page’s server knows every route the page asked for')
  await context.close()
  console.log('web new account: ok')
}
