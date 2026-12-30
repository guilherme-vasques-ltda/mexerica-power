// The composer's model picker: its models, its effort levels and the Apply that saves both.
import { until } from './processes.ts'

import type { Page } from 'playwright-core'

/** Opens the composer's model chip. The menu opens a frame after the press, and a press while
 *  the last one still animates out is lost, so wait for it and press again if it stays shut (#6656). */
export async function openModelChip(page: Page) {
  const chip = page.locator('[data-model-chip]:visible').last()

  await until('the model menu to open', async () => {
    if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click()
    await page
      .locator('[data-model-chip][aria-expanded="true"]:visible')
      .waitFor({ timeout: 2_000 })

    return true
  })
}

/** The open model picker: its choices only count once Apply is pressed, which closes it. */
export const modelPicker = (page: Page) => page.getByRole('dialog', { name: 'Select model' })

export async function applyPicks(page: Page) {
  await modelPicker(page).getByRole('button', { name: 'Apply', exact: true }).click()
  await modelPicker(page).waitFor({ state: 'hidden' })
}

/** Picks a model in the open picker and applies it. */
export async function applyModel(page: Page, name: RegExp) {
  await modelPicker(page).getByRole('option', { name }).click()
  await applyPicks(page)
}
