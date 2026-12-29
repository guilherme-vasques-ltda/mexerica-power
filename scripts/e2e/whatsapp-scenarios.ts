// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The origin's WhatsApp connector is off: Mexerica offers its own WhatsApp bridge instead.
import { client, must } from './binding-access-scenarios.ts'
import { artifacts } from './processes.ts'
import { openConnectors } from './ui.ts'

import type { Scenario } from './ui.ts'

export const whatsappScenarios: Scenario[] = [
  {
    name: 'the origin WhatsApp connector is neither in the catalog nor on the server',
    expected: /"method":"GET","path":"\/whatsapp","status":404,"error_code":"route_not_found"/,
    run: async (page, stack) => {
      const catalog = await openConnectors(page)

      await catalog.getByRole('button', { name: /^Open Slack(?: ·|$)/ }).waitFor()
      const offered = await catalog.getByRole('button', { name: /^Open WhatsApp(?: ·|$)/ }).count()

      must(offered === 0, 'the catalog not to offer the origin WhatsApp connector')
      await page.screenshot({ path: `${artifacts}/whatsapp-not-offered.png` })
      const { status } = await client(stack.apiUrl, stack.token)(
        'GET',
        `/whatsapp?teamId=${stack.teamId}`,
      )

      // The scenarios after this one start from the sidebar, which the Catalog replaces.
      await page.getByRole('button', { name: 'Conversations', exact: true }).click()
      await page.getByRole('tab', { name: 'Jobs' }).waitFor()
      must(status === 404, `the server to have no route for it, got ${String(status)}`)
    },
  },
]
