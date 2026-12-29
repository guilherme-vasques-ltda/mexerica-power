// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An agent's browser tab has an isolated profile, so a file comes down only from a click the person
// allowed: never in a tab that may only read, nor after they refuse the click. Allowed, the system
// asks where to save it (browser-downloads.test.ts), which no scenario here can answer.
import { createServer } from 'node:http'
import { join } from 'node:path'

import { agentBrowser, forClick, forSite, tabOf } from './agent-browser.ts'
import { artifacts } from './processes.ts'
import { newTask } from './ui.ts'

import type { AddressInfo } from 'node:net'
import type { Scenario } from './ui.ts'

export const browserDownloadScenarios: Scenario[] = [
  {
    name: "an agent's browser tab downloads no file the person did not allow",
    run: async (page, stack) => {
      const asked: string[] = []
      const server = createServer((request, response) => {
        asked.push(request.url ?? '')
        if (request.url === '/file') {
          response.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': 'attachment; filename="e2e-agent.txt"',
          })
          response.end('downloaded by the agent')
        } else {
          response.writeHead(200, { 'Content-Type': 'text/html' })
          response.end('<title>E2E files</title><a href="/file">Download</a>')
        }
      })
      const browse = agentBrowser(page, stack, 'agent-download')

      await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
      try {
        const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`

        await newTask(page)
        const reading = tabOf(await browse({ action: 'open', url }, forSite(url, 'Read only')))
        const readOnly = await browse({ tab: reading, name: 'Download' })

        if (!readOnly.refused || !readOnly.answer.includes('This tab is read only.'))
          throw new Error(`A tab that may only read took a click: ${readOnly.answer}`)
        await browse({ action: 'close', tab: reading })

        const acting = tabOf(
          await browse({ action: 'open', url }, forSite(url, 'Ask before acting')),
        )
        const denied = await browse(
          { tab: acting, name: 'Download' },
          forClick('Download', 'Cancel'),
        )

        if (!/stopped\W+refused/.test(denied.answer))
          throw new Error(`The refused click was not reported as refused: ${denied.answer}`)
        await page.screenshot({ path: join(artifacts, 'agent-download.png') })
        if (asked.includes('/file')) throw new Error('The file was asked for without a yes')
        if (asked.filter((path) => path === '/').length < 2)
          throw new Error('The page never opened, so nothing was refused')
        await browse({ action: 'close', tab: acting })
      } finally {
        server.close()
      }
    },
  },
]
