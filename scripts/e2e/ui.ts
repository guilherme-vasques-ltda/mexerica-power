// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a person does in the app that most scenarios repeat.
import { aiListOpener } from './ai-list.ts'
import { showMoreOptions } from './show-more.ts'
import { artifacts, until } from './processes.ts'

import type { Desktop } from './desktop.ts'
import type { Stack } from './stack.ts'
import type { Locator, Page } from 'playwright-core'

export type Scenario = {
  name: string
  /** `desktop` is given by the main scenarios (chain.ts) alone. */
  run: (page: Page, stack: Stack, desktop?: Desktop) => Promise<void>
  /** A backend failure this scenario alone is known to cause. */
  expected?: RegExp
}

// Sizes the page as a smaller window until `restore`. Not `page.setViewportSize`: the app is
// attached over CDP without a viewport, so Playwright has none to go back to (#6874).
export async function sizeWindow(page: Page) {
  const cdp = await page.context().newCDPSession(page)

  return {
    to: (width: number, height: number) =>
      cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 0,
        mobile: false,
      }),
    restore: async () => {
      await cdp.send('Emulation.clearDeviceMetricsOverride')
      await cdp.detach()
    },
  }
}

/** A post in the open chat's transcript. A sidebar row can preview the same words. */
export const transcriptPost = (page: Page, text: string) =>
  page.getByRole('paragraph').filter({ hasText: new RegExp(`^${text}$`) })

/** Types into the conversation composer and sends. */
export async function send(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message' }).click()
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
}

export const waitForDecisionClickHold = (page: Page) => page.waitForTimeout(1_000)

/** Moves the open conversation to `label`'s Claude Code runtime. */
export async function pickAgent(page: Page, label: string, provider = 'Claude Code') {
  const opener = await aiListOpener(page)

  await opener.click()
  await pickInRow(page, label, new RegExp(`^${provider}`), opener)
}

/** Hovers a computer's row, then takes the runtime by key without pressing its action chips.
 *  With `opener`, a menu that closed before the key was pressed is opened again. */
export async function pickInRow(
  page: Page,
  row: string,
  item: RegExp,
  opener?: Pick<Locator, 'click'>,
) {
  // Offline rows have no submenu until their computer comes back.
  const trigger = page
    .getByRole('menu')
    .getByRole('menuitem')
    .filter({ hasText: row })
    .and(page.locator('[aria-haspopup="menu"]'))
    .first()

  const runtime = page
    .locator('[role="menu"][data-nested][data-open]')
    .getByRole('menuitem', { name: item })
    .last()
    .and(page.locator(':not([data-disabled]):not([aria-disabled="true"])'))

  // The menu opens upward, so a computer that joins while it is open slides another row under
  // the pointer and opens that row's submenu instead: hover again until the menu takes the key.
  const menu = page.getByRole('menu').first()
  let pressed = false

  await until(`${row}'s runtime to take the key`, async () => {
    // On a slow computer the menu can take longer than the wait below to close.
    if (!(await menu.isVisible())) {
      if (pressed) return true
      await opener?.click()
    }
    // A submenu the pointer opened shields the rest of the menu from the pointer, and hover()
    // waits for the row rather than moving the pointer. Moving onto the row anyway closes that
    // submenu and lifts the shield, while the pointer stays on the menu (#5902).
    await trigger.hover({ force: true })
    await trigger.hover()
    // Focused first, so a key that lands while the page is slow to answer still counts as pressed.
    await runtime.focus({ timeout: 2_000 })
    pressed = true
    await page.keyboard.press('Enter')
    await menu.waitFor({ state: 'hidden', timeout: 2_000 })

    return !(await menu.isVisible())
  })
}

/** Activates `item` in an open menu by key: a pointer that jumps onto a submenu lands on the
 *  row's hover guard and closes it. Waits for the menu's own word that the item can be taken,
 *  since a runtime is disabled while a move is in flight. */
export async function pickInSubmenu(page: Page, item: Locator) {
  await until(
    'the menu item to take a key',
    async () => (await item.getAttribute('data-disabled')) === null,
  )
  await item.focus()
  await page.keyboard.press('Enter')
}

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

/** The Bot chat's name button, which opens and closes the Bot's details. */
export function botDetailsToggle(page: Page) {
  return page.getByRole('button', { name: 'Agent details', exact: true })
}

/** Opens or closes the Bot chat's details. They can change between the look and the press: a
 *  floating panel closes once the pointer leaves it, a post naming the Bot opens it (#6675). */
export async function setBotDetails(page: Page, open: boolean) {
  const toggle = botDetailsToggle(page)

  await until(`Agent details to be ${open ? 'open' : 'closed'}`, async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click()
    await page
      .locator(`[data-summary-toggle][aria-expanded="${String(open)}"]:visible`)
      .waitFor({ timeout: 2_000 })

    return true
  })
}

/** What a turn its agent refused for usage says, in the app's own words. */
export const USAGE_LIMIT = 'The usage limit was reached. Try again later.'

export async function openEditBot(page: Page, tab: 'General' | 'Instructions' | 'Automations') {
  const tabs = page.getByRole('tablist', { name: 'Edit Agent', exact: true })

  if (!(await tabs.isVisible())) {
    await setBotDetails(page, true)
    await page
      .getByRole('complementary', { name: 'Agent details' })
      .getByRole('button', { name: 'Edit Agent' })
      .click()
  }
  await tabs.getByRole('tab', { name: tab, exact: true }).click()

  return page.getByRole('tabpanel', { name: tab, exact: true })
}

export async function botRuntimeField(page: Page, name: RegExp) {
  return (await openEditBot(page, 'General')).getByRole('button', { name })
}

export async function closeEditBot(page: Page) {
  const tabs = page.getByRole('tablist', { name: 'Edit Agent', exact: true })

  if (!(await tabs.isVisible())) return
  await page.getByRole('button', { name: 'Back to app', exact: true }).click()
  await tabs.waitFor({ state: 'hidden' })
}

/** The runtime or model control: a Bot chat's is a row of its details, a Task's a composer chip. */
export async function settingButton(page: Page, name: RegExp) {
  if (!(await botDetailsToggle(page).isVisible())) return page.getByRole('button', { name })
  await setBotDetails(page, true)

  return page.getByRole('complementary', { name: 'Agent details' }).getByRole('button', { name })
}

/** In a narrow pane the panel floats under the name, start-aligned with it, as the Task summary floats. */
export async function checkBotDetailsFloating(page: Page) {
  // It scales in from the name; measure where it lands.
  await page.waitForTimeout(500)
  const toggle = await botDetailsToggle(page).boundingBox()
  const panel = await page.getByRole('complementary', { name: 'Agent details' }).boundingBox()

  if (!toggle || !panel) throw new Error('The name or the floating details are not on screen')
  if (Math.abs(panel.x - toggle.x) > 1 || panel.y < toggle.y + toggle.height)
    throw new Error(
      `The details float at ${JSON.stringify(panel)}, not under ${JSON.stringify(toggle)}`,
    )
}

/** Opens the Bot's Task from its chat's details. Close them on the way back to the chat. */
export async function openBotTask(page: Page) {
  await setBotDetails(page, true)
  await page
    .getByRole('complementary', { name: 'Agent details' })
    .getByRole('button', { name: 'Job', exact: true })
    .click()
}

export async function openBots(page: Page) {
  const tab = page.getByRole('tab', { name: /^Conversations(?: · \d+)?$/ })

  if (await tab.isVisible()) await tab.click()
  else await page.getByRole('button', { name: 'Conversations', exact: true }).click()
  const show = page.getByRole('button', { name: 'Show sidebar', exact: true }).first()

  if (!(await tab.isVisible()) && (await show.isVisible())) await show.click()
  await tab.waitFor()
}

export async function openJobs(page: Page) {
  const jobs = page.getByRole('tab', { name: 'Jobs' })

  if (!(await jobs.isVisible())) await openBots(page)
  await jobs.click()
}

export async function newTask(page: Page) {
  await openJobs(page)
  await page.getByRole('button', { name: 'New job', exact: true }).click()
  // Until the Bot chat left behind is gone, its details' controls show beside the new Task's.
  await page.getByRole('complementary', { name: 'Agent details' }).waitFor({ state: 'hidden' })
}

/** Opens a sidebar row by its title: a long title's text box runs on under the row's menu. */
export async function openRow(page: Page, title: string) {
  await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
}

export async function openFromSearch(page: Page, name: string) {
  await page
    .getByRole('button', { name: /^Search/ })
    .first()
    .click()
  // fill waits for the field: the dialog opens a frame after the click, and keys typed before
  // that are lost (#4394).
  const search = page.getByRole('dialog', { name: 'Search Agents, jobs and people' })

  await search.getByRole('combobox', { name: 'Search Agents and jobs' }).fill(name)
  await search
    .getByRole('listbox', { name: 'Pages and actions' })
    .getByRole('option')
    .filter({ has: page.getByText(name, { exact: true }) })
    .click()
  if (name === 'Team settings') await showMoreOptions(page)
}

export const openComputers = (page: Page) => openFromSearch(page, 'Computers')

export const connectorsPage = (page: Page) => page.locator('main.plugins-page:visible')

export async function openConnectors(page: Page) {
  await page.getByRole('button', { name: 'Catalog', exact: true }).click()
  const catalog = connectorsPage(page)
  const back = catalog.getByRole('button', { name: 'Back to list', exact: true })

  if (await back.isVisible()) await back.click()
  await catalog.getByRole('heading', { name: 'Connectors', exact: true }).waitFor()

  return catalog
}

export async function pickCatalogConnector(
  page: Page,
  provider: string,
  kind: 'Team connector' | 'Your personal account',
) {
  const catalog = await openConnectors(page)

  await catalog.getByRole('combobox', { name: 'Search connectors' }).fill(provider)
  await page
    .getByRole('option')
    .filter({ has: page.getByText(provider, { exact: true }) })
    .filter({ has: page.getByText(kind, { exact: true }) })
    .click()
}

export async function openStats(page: Page, email: string) {
  await page.getByRole('button', { name: email, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Usage', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Stats', exact: true }).click()
}

/** For review: the window in light and then dark, back to the system theme after. Animations
 * off, so a shot does not catch the colors halfway through the theme's transition. */
export async function shootBothThemes(page: Page, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.screenshot({
      path: `${artifacts}/${name}-${colorScheme}.png`,
      animations: 'disabled',
    })
  }
  await page.emulateMedia({ colorScheme: null })
}
