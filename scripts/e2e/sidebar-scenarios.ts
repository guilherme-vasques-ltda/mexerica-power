// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Scenarios about the sidebar itself.
import { agentEvents } from './agent-log.ts'
import { client, must } from './binding-access-scenarios.ts'
import { checkDockToggleClear } from './chat-presentation.ts'
import { artifacts, until } from './processes.ts'
import { screencast } from './question-scenarios.ts'
import { newTask, send, sizeWindow } from './ui.ts'

import type { Scenario } from './ui.ts'

export const sidebarScenarios: Scenario[] = [
  {
    // The pages' viewport was `overflow: hidden`, which focus still scrolls: every page showed cut off.
    name: 'every sidebar page shows from its left edge, never scrolled sideways',
    run: async (page) => {
      await newTask(page)
      await send(page, 'Hello E2E_DELIVERY:sidebar')
      await page.getByText('ACK E2E_DELIVERY:sidebar').waitFor()
      await checkDockToggleClear(page, 'Task chat header')
      // Open, the dock's tab strip is what runs under the toggle.
      await page.getByRole('button', { name: 'Open workspace panel' }).click()
      await page.getByRole('button', { name: 'Close workspace panel' }).waitFor()
      await page.waitForTimeout(500)
      await checkDockToggleClear(page, 'dock tab strip', '[class*="--dock-toggle-pad"]')
      await page.getByRole('button', { name: 'Close workspace panel' }).click()
      for (const tab of ['Jobs', 'Inbox', 'Conversations']) {
        await page.getByRole('tab', { name: tab }).click()
        await page.waitForTimeout(500)
        await page.screenshot({ path: `${artifacts}/sidebar-${tab.toLowerCase()}.png` })
        const sideways = await page.evaluate(
          () => document.querySelector('.sidebar-swipe-viewport')?.scrollLeft,
        )

        must(sideways === 0, `the ${tab} page not to be scrolled sideways, got ${String(sideways)}`)
      }
    },
  },
  {
    // Collapsing turned the sidebar click-through under a still pointer; the stray
    // leave that followed reopened it as a floating peek over the widened chat.
    name: 'a collapsed sidebar stays hidden until the pointer reaches the left edge',
    run: async (page) => {
      await page.getByRole('tab', { name: 'Jobs' }).click()
      const rail = await page.locator('[data-app-rail]').boundingBox()

      if (!rail) throw new Error('The app rail is missing')
      const edge = rail.x + rail.width + 2
      const card = () =>
        page.evaluate(() => {
          const sidebar = document.querySelector<HTMLElement>('aside.list-card')!
          const { top, left } = sidebar.getBoundingClientRect()

          return { top, left, inert: sidebar.inert }
        })
      const at = async (x: number, y: number, peeking: boolean, what: string) => {
        await page.mouse.move(x, y, { steps: 10 })
        await page.waitForTimeout(700)
        const { left, inert } = await card()

        must(
          left >= edge - 3 === peeking && inert !== peeking,
          `${what}, got the sidebar at ${left} with inert=${String(inert)}`,
        )
      }
      const shoot = async (name: string) => {
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme })
          // Let the theme's color transitions finish.
          await page.waitForTimeout(400)
          await page.screenshot({ path: `${artifacts}/sidebar-${name}-${colorScheme}.png` })
        }
        await page.emulateMedia({ colorScheme: null })
      }
      // The content's own toggle, the only one left once the sidebar is collapsed.
      const show = page
        .getByRole('button', { name: 'Show sidebar' })
        .filter({ visible: true })
        .first()
      const toggleSpot = async (toggle = show) => {
        const box = (await toggle.boundingBox())!

        return { x: box.x + box.width / 2, y: box.y + box.height / 2, bottom: box.y + box.height }
      }
      // A peek floats under the titlebar: the toggle stays where it was, uncovered.
      const peekClearsTitlebar = async (spot: { x: number; y: number; bottom: number }) => {
        const now = await toggleSpot()
        const { top } = await card()
        const onTop = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.ariaLabel,
          now,
        )

        must(
          now.x === spot.x && now.y === spot.y,
          `the toggle to stay put, it moved to ${now.x},${now.y}`,
        )
        must(top >= now.bottom, `the peek to start under the titlebar, got its top at ${top}`)
        must(onTop === 'Show sidebar', `the toggle to stay uncovered, got ${String(onTop)} there`)
      }
      const { x, y } = await toggleSpot(page.getByRole('button', { name: 'Hide sidebar' }))

      await page.mouse.move(x, y)
      await page.mouse.click(x, y)
      await at(x + 2, y + 1, false, 'the sidebar to stay hidden after collapsing')
      await shoot('collapsed')
      const spot = await toggleSpot()

      await at(spot.x, spot.y, false, 'the expand toggle not to peek the sidebar')
      await at(2, 20, false, 'the titlebar corner not to peek the sidebar')
      await at(edge, 300, true, 'the edge beside the rail to peek the sidebar')
      await peekClearsTitlebar(spot)
      await shoot('peek')
      await at(120, 30, false, 'leaving up into the titlebar to end the peek')
      await at(edge, 300, true, 'the edge beside the rail to peek the sidebar again')
      // Out past the left edge, through the strip that opened it.
      await at(120, 300, true, 'the pointer on the peek to keep it')
      await at(-1, 300, false, 'leaving the window to the left to end the peek')
      await at(edge, 300, true, 'the edge beside the rail to peek the sidebar once more')
      await at(700, 300, false, 'leaving past the trailing edge to end the peek')
      // Narrow, with the workspace panel open beside the chat.
      const resize = await sizeWindow(page)

      try {
        await resize.to(960, 680)
        // Emulation keeps the caption reserve of the real window, which puts the panel's
        // toggle past the edge; a real click would scroll the app sideways to reach it.
        await page.getByRole('button', { name: 'Open workspace panel' }).dispatchEvent('click')
        await page.getByRole('button', { name: 'Close workspace panel' }).waitFor()
        await page.waitForTimeout(500)
        const narrow = await toggleSpot()

        await at(edge, 300, true, 'the edge beside the rail to peek the sidebar in a narrow window')
        await peekClearsTitlebar(narrow)
        await shoot('peek-narrow')
        await at(500, 300, false, 'leaving the narrow peek to end it')
        await page.getByRole('button', { name: 'Close workspace panel' }).dispatchEvent('click')
        await page.getByRole('button', { name: 'Open workspace panel' }).waitFor()
      } finally {
        await resize.restore()
      }
      await show.click()
      await page.getByRole('button', { name: 'Hide sidebar' }).waitFor()
    },
  },
]

export const botFoldScenarios: Scenario[] = [
  {
    // #2898: a Bot's tree opened by hand folded again whenever Bots was left.
    name: 'a Bot tree opened by hand stays open after Tasks and back, and after a reload',
    run: async (page, stack) => {
      const api = client(stack.apiUrl, stack.token)
      const count = (event: string) =>
        agentEvents(stack).filter((logged) => logged === event).length
      const introductions = count('finish E2E_DELIVERY:missing')
      const asked = count('permission-asked E2E_DELIVERY:thread')
      // Its own Bot, so no scenario before it decides what the tree holds.
      const row = page.locator('[data-sidebar-row]').filter({ hasText: 'Fold Bot' }).first()
      const show = row.locator('[aria-label="Show helper jobs"]')
      const hide = row.locator('[aria-label="Hide helper jobs"]')
      const mustBeOpen = async (when: string) => {
        await until(
          `the Bot tree to show ${when}`,
          async () => (await show.count()) + (await hide.count()) === 1,
        )
        must((await hide.count()) === 1, `the opened Bot tree to stay open ${when}`)
      }

      await page.getByRole('tab', { name: 'Conversations' }).click()
      // Bots already exist here, so New Bot sits in the + menu.
      await page.getByRole('button', { name: 'New', exact: true }).click()
      await page.getByRole('menuitem', { name: 'New Agent' }).click()
      await page.getByRole('textbox', { name: 'Agent name' }).fill('Fold Bot')
      await page.getByRole('button', { name: 'Create', exact: true }).click()
      await until(
        'the new Bot to introduce itself',
        async () => count('finish E2E_DELIVERY:missing') > introductions,
      )
      const bots = await api('GET', `/agent/conversations?teamId=${stack.teamId}&bots=true`)
      const bot = (bots.body as { conversations: { sessionId: string }[] }).conversations[0]!
      // Out of Full Access, its sub-agent waits for a person to allow its command and so stays
      // in the tree: a finished one sits behind the done badge, remembered before #2898 too.
      const mode = await api('PUT', '/agent/auto-mode/bypass', {
        sessionId: bot.sessionId,
        bypass: false,
      })

      must(mode.status === 200, `the Bot to leave Full Access, got ${String(mode.status)}`)
      await send(page, 'Start a thread E2E_THREAD E2E_DELIVERY:fold')
      await until(
        'the sub-agent to wait on its command',
        async () => count('permission-asked E2E_DELIVERY:thread') > asked,
      )
      // Folded until someone opens it.
      await show.click()
      await mustBeOpen('once opened')
      await page.getByRole('tab', { name: 'Jobs' }).click()
      await page.getByRole('button', { name: 'New job', exact: true }).waitFor()
      await page.getByRole('tab', { name: 'Conversations' }).click()
      await mustBeOpen('after Tasks and back')
      await page.reload()
      await page.getByRole('tab', { name: 'Conversations' }).click()
      await mustBeOpen('after a reload')
      await page.screenshot({ path: `${artifacts}/bot-tree-open-after-reload.png` })
      // Stop the waiting sub-agent, so the scenarios after this one find the computer free.
      const answered = () =>
        agentEvents(stack).filter(
          (event) => /^permission-(?!asked)/.test(event) && event.endsWith(' E2E_DELIVERY:thread'),
        ).length
      const before = answered()

      await page.locator('[data-sidebar-row]').filter({ hasText: 'E2E thread' }).first().click()
      // Stopped before its request is on screen, the app would ask for one that is already gone.
      await page
        .getByRole('button', { name: 'Approve once' })
        .filter({ visible: true })
        .first()
        .waitFor()
      await page.locator('button[title="Stop"]:visible').click()
      await until('the stopped sub-agent to let go of its command', async () => answered() > before)
      // Back in the Bot chat, where the scenarios after this one found the window before.
      await row.click()
    },
  },
  {
    // #3459: until a team's first listing arrived, Bots said "No Bots yet". A team the app has
    // not listed yet, opened while the backend is frozen, holds that listing for as long as needed.
    name: 'Bots shows its skeleton, not "No Bots yet", until a team\'s first listing arrives',
    run: async (page, stack) => {
      const api = client(stack.apiUrl, stack.token)
      const team = await api('POST', '/teams', { name: 'Listing Team' })
      // A workspace's menu item also reads its icon's initials, as "LT Listing Team".
      const workspace = (name: string) =>
        page.getByRole('menuitem', { name: new RegExp(`${name}$`) })
      const switchTo = async (name: string) => {
        // The team switcher at the top of the sidebar, labelled with the team open now.
        await page
          .getByText(/^(?:E2E|Listing Team)$/)
          .first()
          .click()
        await page.getByRole('menuitem', { name: 'Switch team' }).click()
        await workspace(name).waitFor()
      }

      must(team.status < 300, `a second team, got ${String(team.status)}`)
      await switchTo('Listing Team')
      // Frames from the switch to the reveal, for a recording of the loading state and its end.
      const recording = await screencast(page, 'bots-first-listing')

      await stack.freezeBackend(async () => {
        await workspace('Listing Team').click()
        await page.getByRole('tab', { name: 'Conversations' }).click()
        await page.waitForTimeout(1500)
        await page.screenshot({ path: `${artifacts}/bots-first-listing-loading.png` })
        must(
          (await page.getByText('No Agents yet').count()) === 0,
          'Bots not to say "No Agents yet" before its first listing arrived',
        )
        // Nor the main pane's welcome or New Bot intro, which can't yet say whether it is the first.
        must(
          (await page.locator('.t-bot-start.is-shown').count()) === 0 &&
            (await page.locator('[data-berga-welcome]').filter({ visible: true }).count()) === 0,
          'the welcome and the New Agent intro to wait for the first listing',
        )
      })
      await page.getByText('No Agents yet').waitFor()
      // Berga greets a team with no Bot, and New Bot there leads to the ways to make one.
      await page.locator('[data-berga-welcome]').filter({ visible: true }).waitFor()
      await page.locator('main').getByRole('button', { name: 'New Agent', exact: true }).click()
      await page.locator('.t-bot-start.is-shown').getByText('Start with your first Agent').waitFor()
      // Past the reveals, so the capture shows where they land.
      await page.waitForTimeout(800)
      // The reveal moves each line as a whole: the faces still stand side by side.
      const faces = await page
        .locator('.t-bot-start img')
        .evaluateAll((images) => images.map((image) => image.getBoundingClientRect().left))

      must(
        faces.length === 3 && faces[0]! < faces[1]! && faces[1]! < faces[2]!,
        `the intro's three faces in a row, got left edges ${faces.join(', ')}`,
      )
      await page.screenshot({ path: `${artifacts}/bots-first-listing-empty.png` })
      await recording()
      // Back in the first team, where the scenarios after this one found the window before.
      await switchTo('E2E')
      await workspace('E2E').click()
      await page.locator('[data-sidebar-row]').filter({ hasText: 'Fold Bot' }).first().waitFor()
    },
  },
]
