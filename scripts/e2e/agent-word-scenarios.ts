// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// #3250: people meet Agents and Jobs. A Job's own screens name no Agent, and no page says Bot.
// Runs in the Task the scenario before opened and answered.
import { artifacts } from './processes.ts'

import { openConnectors, openFromSearch, openJobs, openStats } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

async function noAgentLabel(page: Page, shot: string) {
  await page.screenshot({ path: `${artifacts}/${shot}.png` })
  const labels = await page
    .getByText(/^Agents?$/)
    .filter({ visible: true })
    .count()

  if (labels > 0) throw new Error(`${String(labels)} visible labels say Agent on ${shot}`)
}

export const agentWordScenarios: Scenario[] = [
  {
    name: 'a Task and the shortcuts list never say Agent',
    run: async (page) => {
      await noAgentLabel(page, 'agent-words-task')
      await openFromSearch(page, 'Keyboard shortcuts')
      await page.getByText('Send message', { exact: true }).waitFor()
      await noAgentLabel(page, 'agent-words-shortcuts')
      await page.keyboard.press('Escape')
    },
  },
  {
    name: 'the home cards on offer never say Bot',
    run: async (page, stack) => {
      const gallery = page.getByRole('dialog')

      await openStats(page, stack.email)
      await page.getByRole('button', { name: 'Add card', exact: true }).click()
      await gallery.getByText('Add cards', { exact: true }).waitFor()
      // The dialog fades in; shoot it once it has settled.
      await page.waitForTimeout(1_000)
      await page.screenshot({ path: `${artifacts}/agent-words-cards.png` })
      const said = (await gallery.innerText()).split('\n').filter((line) => /\bbots?\b/i.test(line))

      if (said.length > 0) throw new Error(`The home cards say Bot: ${said.join(' | ')}`)
      await page.keyboard.press('Escape')
      await openJobs(page)
    },
  },
  {
    name: 'Settings pages never say Bot',
    // The e2e backend has no skills store, so the Skills page's list answers 503.
    expected: /Skills store is not configured|skills_store_unconfigured/,
    run: async (page) => {
      const main = page.locator('main').last()
      const said: string[] = []

      for (const [settings, section, shot] of [
        ['Team settings', 'Instructions', 'agent-words-team-instructions'],
        ['Team settings', 'Skills', 'agent-words-team-skills'],
        ['Team settings', 'Memories', 'agent-words-team-memories'],
        ['Team settings', 'Audit log', 'agent-words-team-audit'],
      ]) {
        await openFromSearch(page, settings!)
        await page.getByRole('searchbox', { name: 'Search settings' }).fill(section!)
        await page.keyboard.press('Enter')
        // Skills shows its name in a toolbar, not a heading.
        await main
          .getByRole('heading')
          .or(main.getByText(section!, { exact: true }))
          .first()
          .waitFor()
        // The section loads its data after it opens; shoot it once it has settled.
        await page.waitForTimeout(1_500)
        await page.screenshot({ path: `${artifacts}/${shot!}.png` })
        // The Audit log names the Agent an earlier scenario made, whose own name says Bot.
        const lines = (await main.innerText())
          .replaceAll('E2E Bot', '')
          .replaceAll('Archive Bot', '')
          .split('\n')
          .filter((line) => /\bbots?\b/i.test(line))

        said.push(...lines.map((line) => `${section!}: ${line}`))
        await page.getByRole('button', { name: 'Back to app' }).click()
      }
      if (said.length > 0) throw new Error(`Settings say Bot: ${said.join(' | ')}`)
    },
  },
  {
    name: 'the Connectors list never says agent',
    run: async (page) => {
      const catalog = await openConnectors(page)
      const search = catalog.getByRole('combobox', { name: 'Search connectors' })
      const said: string[] = []

      for (const provider of ['Microsoft Azure', 'Slack']) {
        await search.fill(provider)
        await search.press('Escape')
        await catalog
          .getByRole('button', { name: new RegExp(`^Open ${provider}(?: ·|$)`) })
          .first()
          .waitFor()
        await page.screenshot({ path: `${artifacts}/agent-words-connectors-${provider}.png` })
        const lines = (await catalog.innerText()).split('\n')

        said.push(...lines.filter((line) => /\bagents?\b/i.test(line)))
      }

      if (said.length > 0) throw new Error(`The Connectors list says agent: ${said.join(' | ')}`)
      await openJobs(page)
    },
  },
]
