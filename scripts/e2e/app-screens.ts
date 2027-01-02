// Mexerica: every screen the app's own buttons lead to, opened and left again. A screen fails when its
// button does nothing, it shows nothing or an error, another button stays marked as the one in view,
// a list on it does not open, or Back does not return to where the person was.
import { openSettings } from './app-areas-steps.ts'
import { openStats } from './ui.ts'
import { until } from './wikis-app-open.ts'

import type { AreaContext } from './app-areas-steps.ts'
import type { Locator, Page } from 'playwright-core'

const RAIL = '[data-app-rail]'
/** What the app says when something broke, whatever the screen. */
const BROKEN =
  /Renderer crash recovery|Something went wrong|could not be shown|Request failed|Item not found|is not available on this server|\bundefined\b|\[object Object\]/iu
/** These open a menu, a search or another window over the screen rather than a screen. */
const NOT_A_SCREEN = /^(Search|Skyberga)/u

/** The words in view outside the rail, which stays the same on every screen. */
const words = (page: Page) =>
  page.evaluate((rail) => {
    const inRail = document.querySelector<HTMLElement>(rail)?.innerText ?? ''

    return document.body.innerText.replace(inRail, '').replaceAll(/\s+/gu, ' ').trim()
  }, RAIL)

/** Waits for the screen to stop changing, as a person waits for it to load. */
async function settled(page: Page) {
  let last = ''

  await until(
    'the screen to settle',
    async () => {
      const now = await words(page)
      const same = now === last

      last = now

      return same
    },
    20_000,
  )

  return last
}

/** Everything that opens a list on this screen must open one; nothing is chosen in it. */
async function listsOpen(page: Page, within: Locator): Promise<string[]> {
  const dead: string[] = []
  const openers = within.locator(
    'button[aria-haspopup]:visible:enabled, [role="combobox"]:visible:enabled, select:visible:enabled',
  )

  for (const opener of await openers.all()) {
    const name = await opener.evaluate(
      (node) => node.getAttribute('aria-label') ?? (node.textContent?.trim() || node.tagName),
    )

    // The system draws the list of a plain select, out of the page's sight.
    if (name === 'SELECT' || (await opener.evaluate((node) => node.tagName)) === 'SELECT') {
      if ((await opener.locator('option').count()) === 0) dead.push(`${name} has nothing to choose`)
      continue
    }
    const opened = () =>
      page
        .locator('[role="menu"]:visible, [role="listbox"]:visible, [role="dialog"]:visible')
        .first()
        .waitFor({ timeout: 5_000 })

    await opener
      .click({ timeout: 5_000 })
      .then(opened)
      .catch(() => dead.push(name))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }

  return dead
}

type Visit = {
  open: () => Promise<unknown>
  /** The one button that may be marked as in view; none when it is left out. */
  mark?: string
  /** What the button brings. */
  area: Locator
}

/** Opens one screen as a person does and reports what is wrong with it. */
async function look(page: Page, { open, mark, area }: Visit, marks: Locator) {
  const wrong: string[] = []
  const before = await settled(page)
  const errors: string[] = []
  const note = (error: Error) => errors.push(error.message)

  page.on('pageerror', note)
  await open()
  const after = await settled(page)

  if (after === before) wrong.push('the button changed nothing')
  const shown = (await area.innerText()).trim()
  const drawn = await area.locator('img:visible, canvas:visible, input:visible').count()

  if (shown.length < 20 && drawn === 0) wrong.push('the screen is empty')
  const broken = BROKEN.exec(after)?.[0]

  if (broken) wrong.push(`it says "${broken}"`)
  const marked = await marks.evaluateAll((all) =>
    all.map((one) => one.getAttribute('aria-label') ?? one.textContent?.trim() ?? ''),
  )
  const others = marked.filter((name) => name !== mark)

  if (others.length > 0) wrong.push(`"${others.join('", "')}" is still marked as the one in view`)
  if (mark && !marked.includes(mark)) wrong.push('its button is not marked as the one in view')
  wrong.push(...(await listsOpen(page, area)).map((name) => `"${name}" did not open`))
  page.off('pageerror', note)
  wrong.push(...errors.map((error) => `error: ${error}`))
  for (const one of wrong) console.log(`    wrong: ${one}`)

  return wrong
}

type Seen = { screen: string; wrong: string[] }
const fail = (seen: Seen[]) => {
  const bad = seen.filter(({ wrong }) => wrong.length > 0)

  if (bad.length > 0)
    throw new Error(bad.map(({ screen, wrong }) => `${screen}: ${wrong.join('; ')}`).join('\n'))
}

const mainOf = (page: Page) => page.getByRole('main').filter({ visible: true }).last()

/** The screens of the column of icons, the top bar and the profile menu; Back leaves each one. */
export async function screensArea({ app, step }: AreaContext) {
  const { page, email } = app
  const rail = page.locator(RAIL)
  const marks = page.locator(
    `${RAIL} [aria-pressed="true"]:visible, .sidebar-page-indicator[aria-selected="true"]:visible`,
  )
  const labels = await rail
    .locator('button[aria-label]:visible')
    .evaluateAll((all) => all.map((one) => one.getAttribute('aria-label') ?? ''))
  const inRail = labels
    .filter((name) => name !== email && !NOT_A_SCREEN.test(name))
    .map((name) => ({
      name,
      mark: name as string | undefined,
      open: () => rail.getByRole('button', { name, exact: true }).click(),
    }))
  // The app opens on the first one, so it is the last to be opened.
  const [first, ...others] = inRail
  const visits = [
    ...others,
    {
      name: 'Control tower',
      mark: undefined,
      open: () =>
        page
          .getByRole('banner')
          .getByRole('button', { name: 'Control tower', exact: true })
          .click(),
    },
    { name: 'Usage, Stats', mark: undefined, open: () => openStats(page, email) },
    ...(first ? [first] : []),
  ]
  const seen: Seen[] = []

  for (const { name, mark, open } of visits) {
    const before = await settled(page)

    await step(`Open ${name}`, async () => {
      seen.push({
        screen: name,
        wrong: await look(page, { open, mark, area: mainOf(page) }, marks),
      })
    })
    await page.getByRole('button', { name: 'Back', exact: true }).first().click()
    if ((await settled(page)).slice(0, 300) !== before.slice(0, 300))
      seen.push({ screen: name, wrong: ['Back did not return to the screen from before'] })
    await open()
  }
  fail(seen)
}

export async function settingsPagesArea({ app, step }: AreaContext) {
  const { page } = app
  const back = page.getByRole('button', { name: 'Back to app', exact: true })
  const before = await settled(page)

  await step('Open Settings and ask for the complete list', async () => {
    await openSettings(app)
    await back.waitFor()
    await page.getByRole('radio', { name: 'Complete', exact: true }).click()
    await settled(page)
  })
  const nav = page.getByRole('complementary').filter({ has: back }).getByRole('navigation')
  const names = await nav
    .getByRole('button')
    .evaluateAll((all) => all.map((one) => one.textContent?.trim() ?? ''))
  const marks = nav.locator('[aria-current="page"]')
  const seen: Seen[] = []

  for (const name of names)
    await step(`Open Settings, ${name}`, async () => {
      const button = nav.getByRole('button', { name, exact: true }).first()
      const visit = { open: () => button.click(), mark: name, area: mainOf(page) }

      // The page Settings opens on is in view already: leave it first.
      if ((await button.getAttribute('aria-current')) === 'page')
        await nav
          .getByRole('button', { name: names.at(-1)!, exact: true })
          .first()
          .click()
      seen.push({ screen: `Settings, ${name}`, wrong: await look(page, visit, marks) })
    })
  await step('Go back to the app: the screen from before is there', async () => {
    await back.click()
    if ((await settled(page)).slice(0, 300) !== before.slice(0, 300))
      seen.push({ screen: 'Back to app', wrong: ['it did not return to the screen from before'] })
  })
  fail(seen)
}
