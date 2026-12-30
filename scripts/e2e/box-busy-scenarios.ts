// A Box whose machine instabox is still pausing (#4094): its owner hears so, and it stays.
import { join } from 'node:path'

import { makeBox } from './box-scenarios.ts'
import { instaboxMachines } from './instabox-stub.ts'
import { artifacts } from './processes.ts'
import { openComputers } from './ui.ts'

import type { Scenario } from './ui.ts'

const STILL_PAUSING = 'The computer is still pausing. Try again in a minute.'

export const boxBusyScenarios: Scenario[] = [
  {
    // #4094: deleting a Box whose suspend was still uploading dropped its row while the
    // machine stayed at instabox. (Resume needs a public backend URL this stack lacks.)
    name: 'a Box still pausing says so on Delete, and stays',
    // The refused delete is its 409, as it should be.
    expected: /box_busy|still pausing/,
    run: async (page, stack) => {
      const { sandboxId, label, remove } = await makeBox(stack, {}, { pausing: true })

      try {
        await openComputers(page)
        const card = page.getByText(label, { exact: true })

        await card.first().waitFor()
        await page.getByRole('button', { name: `Manage ${label}` }).click()
        await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
        await page.getByRole('alertdialog').getByRole('button', { name: 'Delete computer' }).click()
        await page
          .getByText('Could not delete computer')
          .filter({ visible: true })
          .first()
          .waitFor()
        await page.getByText(STILL_PAUSING).filter({ visible: true }).first().waitFor()
        await page.screenshot({ path: join(artifacts, 'box-still-pausing.png') })
        // Error toasts stay until dismissed; this one would cover the next scenario's menu.
        await page
          .getByRole('region', { name: 'Notifications' })
          .getByLabel('Dismiss', { exact: true })
          .last()
          .click()
        if (!(await card.count())) throw new Error('A Box still pausing was deleted')
        if (!instaboxMachines.has(sandboxId)) throw new Error('Its machine went')
        await page.getByText('Back to app', { exact: true }).click()
      } finally {
        remove()
      }
    },
  },
]
