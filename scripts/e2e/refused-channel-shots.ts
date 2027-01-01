// Mexerica: what a channel refused in an automatic turn leaves on Desktop, in pictures. Used by
// `run-automatic-channels.ts`.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { startDesktop } from './desktop.ts'
import { artifacts, until } from './processes.ts'
import { pass } from './run-pi-common.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { openBotTask, openBots, openRow } from './ui.ts'

import type { Stack } from './stack.ts'

/** The language of the person's account, and of the app in the pictures. */
export const LOCALE = process.env.LOCALE ?? 'en'
const catalog = (path: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, '../../apps/desktop/src', path), 'utf8'),
  ) as Record<string, string>
const words = catalog(
  LOCALE === 'en' ? 'mexerica/plain-text/en.json' : `i18n/locales/${LOCALE}.json`,
)

export const said = (text: string) => words[text] ?? text

/** The conversation, the access and the automation of each Agent, as its owner sees them. */
export async function shots(stack: Stack, agents: { provider: string; title: string }[]) {
  const { page } = await startDesktop(stack.apiUrl)
  const shot = (name: string) => page.screenshot({ path: join(artifacts, `${name}-${LOCALE}.png`) })
  const speak = async (locale: string) => {
    await page.evaluate((value) => localStorage.setItem('nuphos.locale', value), locale)
    await page.reload()
  }

  page.setDefaultTimeout(30_000)
  await speak('en')
  for (const scenario of signInScenarios) await scenario.run(page, stack)
  try {
    for (const { provider, title } of agents) {
      await openBots(page)
      await openRow(page, title)
      await openBotTask(page)
      await page.getByText(`END-${provider}-full-access-routine`).first().waitFor()
      await speak(LOCALE)
      const change = page.getByRole('button', { name: said('Change access'), exact: true }).first()

      // Only the part of a long conversation in sight is drawn.
      await page.getByText(`END-${provider}-full-access-routine`).first().waitFor()
      await page.mouse.move(850, 400)
      await until('the refusal in the conversation', async () => {
        if (await page.getByText(`END-${provider}-answer-where-called`).first().isVisible())
          return change.isVisible()
        await page.mouse.wheel(0, -400)
        await page.waitForTimeout(300)

        return false
      })
      await shot(`${provider}-conversation`)
      await change.click()
      const tabs = page.getByRole('tablist', { name: said('Edit Bot'), exact: true })

      await tabs.waitFor()
      await page.waitForTimeout(1_000)
      await shot(`${provider}-access`)
      await tabs.getByRole('tab', { name: said('Automations'), exact: true }).click()
      await page.getByText(`Routine ${provider}`).filter({ visible: true }).last().click()
      await page
        .getByRole('button', { name: said('Edit'), exact: true })
        .last()
        .click()
      const dialog = page.getByRole('dialog', { name: said('Edit automation'), exact: true })

      await dialog.getByText(said('Post in another channel')).scrollIntoViewIfNeeded()
      await shot(`${provider}-automation`)
      await dialog.getByRole('button', { name: said('Change access'), exact: true }).waitFor()
      await speak('en')
      if (await page.getByRole('button', { name: 'Back to app', exact: true }).isVisible())
        await page.getByRole('button', { name: 'Back to app', exact: true }).click()
    }
    pass('the owner sees it on Desktop, in the conversation and in the automation')
  } catch (error) {
    await shot('failed')
    throw error
  }
}
