// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An agent's tab in Mexerica Desktop has an isolated profile, which takes no recording and no script
// of the agent's own. The headless browser of `nuphos agent` records (cli-browser-scenarios.ts).
import { agentBrowser, forSite, tabOf } from './agent-browser.ts'
import { servePage } from './cli-browser-scenarios.ts'
import { newTask } from './ui.ts'

import type { Scenario } from './ui.ts'

const REFUSED = 'This profile only accepts structured actions. Use look, act, verify or handoff.'

export const browserVideoScenarios: Scenario[] = [
  {
    name: "an agent's Desktop browser tab takes no recording and no script, and is still read",
    run: async (page, stack) => {
      const site = await servePage()
      const browse = agentBrowser(page, stack, 'agent-recording')

      try {
        await newTask(page)
        const tab = tabOf(
          await browse(
            { action: 'open', url: `${site.url}/next` },
            forSite(site.url, 'Ask before acting'),
          ),
        )

        for (const args of [
          { action: 'record_start', tab, video: true },
          { action: 'record_stop', tab },
          { action: 'eval', tab, script: 'document.title' },
        ]) {
          const { answer, refused } = await browse(args)

          if (!refused || !answer.includes(REFUSED))
            throw new Error(`${args.action} was not refused: ${answer}`)
        }
        const seen = await browse({ action: 'verify', tab, expected: 'next' })

        if (!/matched\W+true/.test(seen.answer))
          throw new Error(`The page could not be read: ${seen.answer}`)
        await browse({ action: 'close', tab })
      } finally {
        site.close()
      }
    },
  },
]
