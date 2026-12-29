// The sign-in screen of the app, filled as a person does, in Portuguese.
import { until } from './processes.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

export async function signIn(page: Page, stack: Stack) {
  await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR'))
  await page.reload()
  // The stack signed in with a code of its own; this window asks for another.
  const used = stack.signInCode(stack.email)

  await page.locator('input[type=email]').fill(stack.email)
  await page.keyboard.press('Enter')
  const code = page.locator('input[placeholder="000000"]')

  await code.waitFor()
  await until('a new sign-in code', async () => stack.signInCode(stack.email) !== used)
  await code.fill(stack.signInCode(stack.email) ?? '')
  const documents = page.getByRole('checkbox')

  await documents.first().waitFor()
  for (const document of await documents.all()) await document.check()
  await page.getByRole('button', { name: 'Aceitar e continuar' }).click()
}

/** Berga greets an account with no Bot, and New Bot there leads to the ways to make one. */
export async function fromScratch(page: Page) {
  await page.getByRole('button', { name: 'Novo Agente', exact: true }).last().click()
  await page.getByRole('button', { name: /^Criar do zero/ }).click()
}
