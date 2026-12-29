// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// #3298: the Bot chat edits the Bot's own permission mode and model, in Bot details since #3790 and #4766.
// The E2E Bot's setup finished in a scenario before; this one opens the Bot's chat itself.
import { artifacts } from '../processes.ts'
import { openBotTask, setBotDetails } from '../ui.ts'

import type { Scenario } from '../ui.ts'
import type { Page } from 'playwright-core'

/** The composer in front: a Bot chat stays mounted, inert, behind the Bot's own page. */
const composer = (page: Page) =>
  page.locator(
    "xpath=//*[contains(concat(' ', @class, ' '), ' composer-surface ')][not(ancestor::*[@inert])] >> visible=true",
  )

const botPage = (page: Page) => page.locator('.t-bot-task-mode[data-open="true"]:visible')

/** A Bot chat's control is in its details, the Bot's page's in its composer. */
const control = (page: Page, chat: boolean, name: RegExp) =>
  (chat ? page.getByRole('complementary', { name: 'Agent details' }) : botPage(page)).getByRole(
    'button',
    { name },
  )

function modelButton(page: Page, chat: boolean, model?: string) {
  if (chat) {
    const row = control(page, true, /^(?:AI used|Model settings)\b/)

    return model ? row.filter({ has: page.getByText(new RegExp(`^${model}(?:\\s|$)`)) }) : row
  }

  return control(
    page,
    false,
    model ? new RegExp(`^Model settings: ${model}\\b`) : /^Model settings/,
  ).and(botPage(page).locator('[data-model-chip]'))
}

type PermissionMode = 'Full Access' | 'Auto Mode'

function permissionButton(page: Page, chat: boolean) {
  const button = control(page, chat, /Authorization mode/)

  return chat ? button : button.and(botPage(page).locator('.composer-surface button'))
}

async function waitForPermissionMode(page: Page, chat: boolean, mode: PermissionMode) {
  const button = permissionButton(page, chat)

  await (
    chat
      ? button.getByText(mode, { exact: true })
      : button.and(page.locator(`[aria-description="${mode}"]`))
  ).waitFor()
}

async function setPermissionMode(page: Page, chat: boolean, mode: PermissionMode) {
  await permissionButton(page, chat).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${mode}`) }).click()
  await waitForPermissionMode(page, chat, mode)
}

async function setModel(page: Page, chat: boolean, model: string) {
  await modelButton(page, chat).click()
  const choice = new RegExp(`\\b${model}\\b`)

  await page
    .getByRole('option', { name: choice })
    .or(page.getByRole('menuitemcheckbox', { name: choice }))
    .click()
  const apply = page
    .getByRole('dialog', { name: 'Select model' })
    .getByRole('button', { name: 'Apply', exact: true })

  if (await apply.isVisible()) await apply.click()
  await modelButton(page, chat, model).waitFor()
}

const scenario: Scenario = {
  name: "the Bot chat and the Bot's own page change the same permission mode and model",
  run: async (page) => {
    const chat = () => composer(page)

    // The scenario before may have left a Task open.
    await page.getByRole('tab', { name: /^Conversations/ }).click()
    await page.locator('[data-sidebar-row]').filter({ hasText: 'E2E Bot' }).first().click()
    await page.locator('[aria-placeholder="Message E2E Bot"]').waitFor()
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark')
      document.documentElement.classList.add('light')
    })
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
    await page.waitForTimeout(1_000)
    await chat().screenshot({ path: `${artifacts}/bot-controls-composer-light.png` })
    // From the chat: the Bot's page shows what was picked there.
    await setBotDetails(page, true)
    await setPermissionMode(page, true, 'Auto Mode')
    await setPermissionMode(page, true, 'Full Access')
    await setModel(page, true, 'fixture-large')
    // Its setup has finished, so the Bot's page opens from the chat.
    await openBotTask(page)
    const back = botPage(page).getByRole('button', { name: 'Back to chat', exact: true })

    await back.waitFor()
    await modelButton(page, false, 'fixture-large').waitFor()
    await waitForPermissionMode(page, false, 'Full Access')
    // From the Bot's page: the chat shows what was picked there.
    await setPermissionMode(page, false, 'Auto Mode')
    await setModel(page, false, 'fixture-small')
    await back.click()
    await page.locator('.t-bot-task-mode').waitFor({ state: 'detached' })
    await setBotDetails(page, true)
    await modelButton(page, true, 'fixture-small').waitFor()
    await waitForPermissionMode(page, true, 'Auto Mode')

    await setBotDetails(page, false)

    await chat().screenshot({ path: `${artifacts}/bot-controls-composer-after-light.png` })
    // The Bot stays in Auto Mode: the Task scenario that runs last starts in Full Access,
    // so a Bot's mode leaking into the default for new chats fails there.
  },
}

export default scenario
