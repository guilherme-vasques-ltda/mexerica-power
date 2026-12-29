// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// #4230 and #5664: show brings an agent's browser tab and its sign-in popup up in the dock, never in
// a window of their own, and switching away from the tab or closing it wakes the conversation.
import { createServer } from 'node:http'
import { join } from 'node:path'

import { agentBrowser, forClick, forSite, tabOf } from './agent-browser.ts'
import { agentLog } from './agent-log.ts'
import { artifacts, until } from './processes.ts'
import { newTask } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { AddressInfo } from 'node:net'

export const browserHandBackScenarios: Scenario[] = [
  {
    name: 'an agent tab and its sign-in popup come on screen in the dock; leaving or closing it wakes the agent',
    run: async (page, stack) => {
      const server = createServer((request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/html' })
        // A fictional site whose sign-in runs in a popup, as OAuth does.
        response.end(
          request.url === '/oauth'
            ? "<title>E2E OAuth</title><button onclick=\"opener.postMessage('signed-in', '*'); close()\">Allow</button>"
            : `<title>E2E site ${request.url ?? ''}</title><h1 id="state">Signed out</h1>` +
                "<button onclick=\"open('/oauth', 'oauth', 'width=480,height=600')\">Sign in</button>" +
                '<script>onmessage = () => { state.textContent = "Signed in" }</script>',
        )
      })
      const browse = agentBrowser(page, stack, 'browser-hand-back')
      // A turn the person never sent: no delivery marker in its prompt.
      const woke = (from: number, session: string) =>
        agentLog(stack)
          .slice(from)
          .some(
            (entry) =>
              entry.event === 'start' && entry.sessionId === session && !entry.markers?.length,
          )
      const cdp = await page.context().browser()?.newBrowserCDPSession()

      if (!cdp) throw new Error('the app is not attached over CDP')
      // The app's windows. Playwright lists a dock tab's webview as a page too, so ask Chromium.
      // Compared by id, since a notice an earlier scenario left can close on its own meanwhile.
      const windows = async () =>
        new Set(
          (await cdp.send('Target.getTargets')).targetInfos
            .filter(({ type }) => type === 'page')
            .map(({ targetId }) => targetId),
        )
      const opensWindow = async (since: Set<string>) =>
        [...(await windows())].some((id) => !since.has(id))
      const dockTab = (url: string) =>
        page.locator(`button[data-page-path$="${encodeURIComponent(url)}"]`)

      await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
      try {
        const site = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
        const [first, second] = ['first', 'second'].map((path) => `${site}/${path}`)

        await newTask(page)
        const before = await windows()
        const tab = tabOf(
          await browse({ action: 'open', url: first }, forSite(first, 'Ask before acting')),
        )

        if (await opensWindow(before)) throw new Error('open made a window of its own')
        await browse({ tab, name: 'Sign in' }, forClick('Sign in', 'Allow once'))
        // The app's own dialogs are pages too, so the popup is told by its address.
        const signInPopup = () =>
          page
            .context()
            .pages()
            .find((candidate) => candidate.url() === `${site}/oauth`)

        await until('the sign-in popup to open', async () => signInPopup())
        const popup = signInPopup()!

        await popup.waitForLoadState()
        const beforeShow = await windows()
        // A window that was never shown still reads as visible on a Mac, so the popup's staying
        // hidden until show is covered by webview-guard.test.ts.
        const shown = await browse({ action: 'show', tab })

        if (await opensWindow(beforeShow)) throw new Error('show made a window of its own')
        await dockTab(first).waitFor()
        await page.screenshot({ path: join(artifacts, 'browser-hand-back-shown.png') })
        // The person signs in; the popup closes itself and the page reads the result.
        await popup.getByRole('button', { name: 'Allow' }).click()
        const signedIn = await browse({ action: 'verify', tab, expected: 'Signed in' })

        if (!/matched\W+true/.test(signedIn.answer)) throw new Error('the sign-in did not finish')

        // Switching to another tab leaves the shown one: the agent wakes.
        const other = tabOf(
          await browse({ action: 'open', url: second }, forSite(second, 'Ask before acting')),
        )
        const beforeSwitch = agentLog(stack).length

        // The tab's own buttons cover the middle of a narrow tab, so click its title.
        await dockTab(second).click({ position: { x: 12, y: 12 } })
        await until('the agent to wake after the person switched away', async () =>
          woke(beforeSwitch, shown.session),
        )

        // Closing a shown tab wakes it too.
        await browse({ action: 'show', tab: other })
        const beforeClose = agentLog(stack).length

        await dockTab(second).hover()
        await dockTab(second)
          .locator('..')
          .getByRole('button', { name: /^Close tab/ })
          .click()
        await until('the agent to wake after the person closed the tab', async () =>
          woke(beforeClose, shown.session),
        )
        await page.screenshot({ path: join(artifacts, 'browser-hand-back-woken.png') })
      } finally {
        server.close()
      }
    },
  },
]
