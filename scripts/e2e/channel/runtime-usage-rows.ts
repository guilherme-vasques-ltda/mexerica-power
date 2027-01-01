// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// #6248: the AI menu, plan meter and Bot details agree on usage reported by the computer.
import { openBotChat } from '../channel-quotes.ts'
import { computerWithUsage, pickRuntime } from '../channel-helpers.ts'
import { artifacts } from '../processes.ts'
import { newTask, pickInRow, setBotDetails } from '../ui.ts'
import { agents, claude } from '../usage-fixtures.ts'

import type { Page } from 'playwright-core'
import type { Scenario } from '../ui.ts'

// A name of its own: the list may still offer the computer another scenario just removed.
const COMPUTER = 'Usage Mac'

function check(name: string, ok: boolean, detail: unknown) {
  if (!ok) throw new Error(`${name}: ${JSON.stringify(detail)}`)
}

const light = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.classList.add('light')
  })

const scenario: Scenario = {
  name: 'the AI menu, plan meter and Bot details show the 5-hour and weekly usage',
  run: async (page, stack) => {
    await light(page)
    const forget = await computerWithUsage(stack, COMPUTER, undefined, undefined, claude, agents)

    try {
      // Bot details: the Runtime section.
      await openBotChat(page)
      await pickRuntime(page, COMPUTER, /^Claude Code/)
      await setBotDetails(page, true)
      const details = page.getByRole('complementary', { name: 'Agent details' })

      // The gauges follow the usage poll: wait for the second window's, not for a while.
      const gauges = details.getByRole('progressbar', { name: 'Usage remaining' })

      await gauges.nth(1).waitFor({ timeout: 30_000 })
      const bars = await gauges.count()

      const detailGauge = await details
        .getByRole('progressbar', { name: 'Usage remaining' })
        .first()
        .boundingBox()

      check(
        'Agent details: one gauge per window, each with a width',
        bars === 2 && (detailGauge?.width ?? 0) > 20,
        { bars, detailGauge },
      )
      await details.screenshot({ path: `${artifacts}/usage-rows-bot-details-light.png` })
      await setBotDetails(page, false)
      // The Bot goes back to the fixture runtime, as the scenarios after this one need it to answer.
      await pickRuntime(page, 'E2E fixture agent', /^Claude Code/)

      // The runtime menu: the computer's submenu.
      await newTask(page)
      await page.getByRole('button', { name: /^AI:/ }).click()
      const row = page
        .getByRole('menu')
        .getByRole('menuitem')
        .filter({ hasText: COMPUTER })
        .and(page.locator('[aria-haspopup="menu"]'))
        .first()

      await row.hover()
      const submenu = page.locator('[role="menu"][data-nested][data-open]').last()

      await submenu.getByText('Claude Code').first().waitFor({ timeout: 30_000 })
      await submenu.getByText('Grok').first().waitFor({ timeout: 30_000 })
      await page.waitForTimeout(800)
      const text = (await submenu.textContent()) ?? ''
      const box = await submenu.boundingBox()

      check('Claude Code: 5h 100%, Week 18%', /5h.*100%.*Week.*18%/u.test(text), text)
      check('Codex: 5h 62%, Week 0%', /5h.*62%.*Week.*0%/u.test(text), text)
      check('OpenCode Go: Roll 90%, Week 75%', /Roll.*90%.*Week.*75%/u.test(text), text)
      check(
        'Antigravity: its tightest 5h and Week windows, named by model',
        /5h Claude & GPT.*0%.*Week Gemini.*85%/u.test(text),
        text,
      )
      check('Grok: Month 55%', /Month.*55%/u.test(text), text)
      check('the Opus window stays out of the lines', !/12%/u.test(text), text)
      const menuGauge = await submenu.getByRole('progressbar').first().boundingBox()

      check('the menu gauges have a width', (menuGauge?.width ?? 0) > 20, menuGauge)
      const aligned = await submenu.evaluate((root) => {
        const edge = root.getBoundingClientRect().right
        const bars = [...root.querySelectorAll('[role="progressbar"]')].map((el) =>
          el.getBoundingClientRect(),
        )
        const resets = [...root.querySelectorAll('svg.lucide-rotate-cw')].map(
          (el) => el.parentElement?.getBoundingClientRect().right ?? 0,
        )

        return {
          sameGauge: bars.every(
            (r) =>
              Math.round(r.left) === Math.round(bars[0].left) &&
              Math.round(r.width) === Math.round(bars[0].width),
          ),
          resetsInside: resets.every((right) => right <= edge),
        }
      })

      check(
        'every runtime shares one gauge column and no reset overflows',
        aligned.sameGauge && aligned.resetsInside,
        aligned,
      )
      check('a scoped runtime widens the submenu to 368', Math.round(box?.width ?? 0) === 368, box)
      await page.screenshot({ path: `${artifacts}/usage-rows-menu-light.png` })

      await pickInRow(page, COMPUTER, /^Claude Code/)

      // The composer chip.
      const composer = page.locator('.composer-surface:visible').last()
      const gauge = composer.getByRole('meter', { name: 'Usage remaining' })
      const plan = composer.getByRole('button', { name: /^Plan · Claude Code/ })
      const ai = composer.getByRole('button', { name: /^AI:/ })

      await gauge.and(composer.locator('[aria-valuenow="12"]')).waitFor()
      await composer.getByText('12% left', { exact: true }).waitFor()
      const [surface, usage, runtime] = await Promise.all([
        composer.boundingBox(),
        plan.boundingBox(),
        ai.boundingBox(),
      ])

      check(
        'hero: the plan and AI controls are separate and inside the composer',
        !!surface &&
          !!usage &&
          !!runtime &&
          usage.x >= surface.x &&
          usage.x + usage.width <= runtime.x &&
          runtime.x + runtime.width <= surface.x + surface.width,
        { surface, usage, runtime },
      )
      await page.screenshot({ path: `${artifacts}/usage-rows-chip-hero-light.png` })
      await plan.hover()
      for (const name of [/^5h: 100% left/, /^Week: 18% left/, /^.*Opus.*: 12% left/])
        await page.getByText(name).filter({ visible: true }).waitFor({ timeout: 10_000 })
      await page.screenshot({ path: `${artifacts}/usage-rows-chip-tooltip-light.png` })
      await page.mouse.move(0, 0)

      const cdp = await page.context().newCDPSession(page)
      const height = await page.evaluate(() => window.innerHeight)

      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 600,
        height,
        deviceScaleFactor: 0,
        mobile: false,
      })
      await gauge.and(composer.locator('[aria-valuenow="12"]')).waitFor()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${artifacts}/usage-rows-chip-narrow-light.png` })
      await cdp.send('Emulation.clearDeviceMetricsOverride')

      // A used-up window, in red with when it resets.
      await pickRuntime(page, COMPUTER, /^Codex/)
      await gauge.and(composer.locator('[aria-valuenow="0"]')).waitFor()
      await composer.getByRole('button', { name: /^Plan · Codex/ }).hover()
      await page
        .getByText(/^Week: 0% left · resets in /)
        .filter({ visible: true })
        .waitFor()
      await page.screenshot({ path: `${artifacts}/usage-rows-chip-exhausted-light.png` })

      // Per-model windows without an account plan stay in the menu, not the plan meter.
      await pickRuntime(page, COMPUTER, /^Antigravity/)
      await gauge.waitFor({ state: 'hidden' })
    } finally {
      forget()
    }
  },
}

export default scenario
