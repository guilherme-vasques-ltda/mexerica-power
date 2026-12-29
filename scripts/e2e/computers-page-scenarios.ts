// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Computers page's own toolbar: what its search searches.
import { join } from 'node:path'

import { client, join as joinTeam } from './binding-access-scenarios.ts'
import { laptopOnline } from './laptop-fixture.ts'
import { artifacts, until } from './processes.ts'
import { openComputers, sizeWindow } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { Locator, Page } from 'playwright-core'

/** Whether the input's placeholder is drawn whole, measured in its own font. */
const placeholderFits = (input: Locator) =>
  input.evaluate((element) => {
    const box = element as HTMLInputElement
    const style = getComputedStyle(box)
    const context = document.createElement('canvas').getContext('2d')!

    context.font = style.font
    const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)

    return context.measureText(box.placeholder).width <= room
  })

// Seven made-up agents, beside the Box's own Claude Code (#5774).
const SEVEN = ['codex', 'grok', 'claude-code', 'opencode', 'hermes', 'cursor', 'pi'].map(
  (provider, i) => ({ provider, label: `E2E runtime ${String(i + 1)}` }),
)

/** Checks the card shows each of its agents whole and within it, then opens the last one. */
async function cardHoldsAgents(page: Page, label: string, shot: string) {
  const agents = page.getByRole('list', { name: 'AIs', exact: true })
  const card = page.locator('li').filter({ hasText: label }).filter({ has: agents })

  await card.waitFor()
  await card.scrollIntoViewIfNeeded()
  // The card leaves OpenCode out: the list of every AI below has it.
  for (const { provider, label: name } of SEVEN) {
    const tile = card.getByRole('button', { name: new RegExp(`^Open ${name}\\b.* details$`, 'u') })

    if (provider !== 'opencode') await tile.waitFor()
    else if ((await tile.count()) > 0) throw new Error(`${label} lists OpenCode on its card`)
  }
  await page.waitForTimeout(1_500)
  await page.screenshot({ path: join(artifacts, `${shot}.png`) })
  const outside = await card.evaluate((element) => {
    const box = element.getBoundingClientRect()

    return [...element.querySelectorAll('ul button')]
      .filter((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect()

        return left < box.left || right > box.right || top < box.top || bottom > box.bottom
      })
      .map((button) => button.textContent)
  })

  if (outside.length > 0) throw new Error(`${label}'s card cuts off ${outside.join(', ')}`)
  const last = SEVEN.at(-1)!.label

  await card.getByRole('button', { name: new RegExp(`^Open ${last}\\b.* details$`, 'u') }).click()
  const details = page.getByRole('complementary', { name: new RegExp(last, 'u') })

  await details.waitFor()
  await page.screenshot({ path: join(artifacts, `${shot}-details.png`) })
  await details.getByRole('button', { name: 'Close', exact: true }).click()

  return card
}

export const computersPageScenarios: Scenario[] = [
  {
    // #5774: with many agents the card once cut off what it shows.
    name: 'a computer with many agents shows each on its card, and any of them opens',
    run: async (page, stack) => {
      const owner = client(stack.apiUrl, stack.token)
      const teammate = await joinTeam(stack, owner, 'box-owner')
      const offline = [
        await laptopOnline(stack, {
          box: 'E2E Box seven',
          diskPercent: 46,
          agentInstances: true,
          instances: SEVEN,
        }),
        await laptopOnline(stack, {
          box: { label: 'E2E Box shared', ownerId: teammate.id },
          diskPercent: 46,
          agentInstances: true,
          instances: SEVEN,
        }),
      ]

      try {
        await openComputers(page)
        const own = await cardHoldsAgents(page, 'E2E Box seven', 'computers-seven-runtimes')

        await own.getByRole('button', { name: 'New AI on E2E Box seven' }).waitFor()
        // A teammate's, which this person may only use: whom to ask stands where New AI would be.
        const shared = await cardHoldsAgents(page, 'E2E Box shared', 'computers-seven-shared')

        await shared.getByRole('listitem').filter({ hasText: /^Ask / }).waitFor()
        if ((await shared.getByRole('button', { name: 'New AI on E2E Box shared' }).count()) > 0)
          throw new Error('A computer this person may only use offers to add an AI')
        await page.getByText('Back to app', { exact: true }).click()
      } finally {
        for (const goOffline of offline) goOffline()
      }
    },
  },
  {
    // #3786: "2 items" beside the search counted the runtimes below the fold, not the computers.
    name: 'the Computers page search says it searches runtimes, whole at any width, and finds one',
    run: async (page) => {
      await openComputers(page)
      const search = page.getByRole('textbox', { name: 'Search AIs' })
      const runtimes = page.getByRole('region', { name: 'AIs' })
      const rows = runtimes.getByRole('button')
      const height = await page.evaluate(() => window.innerHeight)

      await search.waitFor()
      if ((await search.getAttribute('placeholder')) !== 'AIs')
        throw new Error('The search does not say what it searches')
      await until('a runtime to be listed', async () => (await rows.count()) > 0)
      // The cards fade in; the picture is taken once they have.
      await page.waitForTimeout(1_500)
      await page.screenshot({ path: join(artifacts, 'computers-toolbar.png') })
      if (!(await placeholderFits(search))) throw new Error('The search placeholder is cut off')
      // The app's narrowest window.
      const resize = await sizeWindow(page)

      await resize.to(900, height)
      try {
        await page.waitForTimeout(500)
        await page.screenshot({ path: join(artifacts, 'computers-toolbar-900.png') })
        if (!(await placeholderFits(search)))
          throw new Error('The search placeholder is cut off at 900 px')
      } finally {
        await resize.restore()
      }
      const name = (await rows.first().locator('.font-medium').innerText()).trim()

      await search.fill(name)
      await rows.first().scrollIntoViewIfNeeded()
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(artifacts, 'computers-search-runtimes.png') })
      if (!(await rows.first().innerText()).includes(name))
        throw new Error(`Searching for ${name} did not list it`)
      await search.fill('')
      await page.getByText('Back to app', { exact: true }).click()
    },
  },
]
