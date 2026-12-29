// The composer's @ menu opens complete: everything it offers was listed before the @.
import { writeFileSync } from 'node:fs'

import { artifacts } from './processes.ts'
import { newTask } from './ui.ts'

import type { Scenario } from './ui.ts'

type Watched = Window & { mentionMenu?: string[] }

/** The @ menu's sections, as one line. */
const menuText = () =>
  [...document.querySelectorAll('[role="listbox"] [role="group"]')]
    .map((group) => group.textContent)
    .join(' | ')

export const mentionScenarios: Scenario[] = [
  {
    // Reported as the menu filling in section by section, a read per keystroke.
    name: 'every @ shows the whole menu at once, and typing only narrows it',
    run: async (page) => {
      await newTask(page)
      await page.getByRole('textbox', { name: 'Message' }).click()
      // Every distinct menu the window shows, from before the @ on.
      await page.evaluate(`(() => {
        const read = ${menuText.toString()}
        const seen = (window.mentionMenu = [])
        new MutationObserver(() => {
          const text = read()
          if (text && seen.at(-1) !== text) seen.push(text)
        }).observe(document.body, { childList: true, subtree: true, characterData: true })
      })()`)
      await page.keyboard.type('@')
      await page.screenshot({ path: `${artifacts}/mention-menu-at.png` })
      // Long enough for any read the @ started to answer and show.
      await page.waitForTimeout(1_500)
      const opened = await page.evaluate(() => (window as Watched).mentionMenu ?? [])

      await page.keyboard.type('E2E', { delay: 150 })
      await page.waitForTimeout(1_000)
      await page.screenshot({ path: `${artifacts}/mention-menu-filtered.png` })
      const typed = await page.evaluate(() => (window as Watched).mentionMenu ?? [])

      const groups = (text: string) => ({
        people: text.includes('People'),
        botsAndJobs: text.includes('Agents and jobs'),
      })

      writeFileSync(
        `${artifacts}/mention-menu-frames.json`,
        JSON.stringify(typed.map(groups), null, 2),
      )
      if (opened.length !== 1)
        throw new Error(`The @ menu filled in over ${String(opened.length)} steps`)
      // By section, not by row: which chats fill the five rows depends on the scenarios before.
      const first = groups(opened[0])

      if (!first.people || !first.botsAndJobs)
        throw new Error('The @ menu opened without the People and Bots and jobs sections')
      // One change at most per keystroke, and Bots and tasks still offered.
      if (typed.length > opened.length + 3 || !groups(typed.at(-1) ?? '').botsAndJobs)
        throw new Error('Typing did not just narrow the menu while keeping Bots and jobs')
      await page.keyboard.press('Escape')
      await page.keyboard.press('ControlOrMeta+A')
      await page.keyboard.press('Backspace')
    },
  },
]
