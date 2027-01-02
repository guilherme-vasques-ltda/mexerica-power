// The owner moves a Bot to another runtime in Edit Bot > General or in its details; both read the same.
import { randomUUID } from 'node:crypto'

import { confirmMove } from '../confirm-move.ts'
import { computerWithUsage, pickRuntime } from '../channel-helpers.ts'
import { botRuntimeField, closeEditBot, pickInRow, setBotDetails } from '../ui.ts'

import type { Scenario } from '../ui.ts'

export default {
  name: "a Bot's runtime is changed in Edit Bot > General and in its details, and both show it",
  run: async (page, stack) => {
    const computer = 'E2E edit-runtime computer'
    const disconnect = await computerWithUsage(stack, computer, randomUUID())

    try {
      await page.getByRole('tab', { name: 'Conversations' }).click()
      await page.locator('[data-sidebar-row]').filter({ hasText: 'E2E Bot' }).first().click()
      await (await botRuntimeField(page, /^AI:/)).click()
      await pickInRow(page, computer, /^Claude Code/)
      await confirmMove(page, await botRuntimeField(page, new RegExp(`^AI: .*${computer}`)))
      await closeEditBot(page)
      await setBotDetails(page, true)
      await page
        .getByRole('complementary', { name: 'Agent details' })
        .getByRole('button', { name: new RegExp(`^AI: .*${computer}`) })
        .waitFor({ timeout: 60_000 })
      // Back from the details, where the Edit Bot field then names it again.
      await pickRuntime(page, 'E2E fixture agent', /^Claude Code/)
      await (await botRuntimeField(page, /^AI: .*E2E fixture agent/)).waitFor()
      await closeEditBot(page)
    } finally {
      disconnect()
    }
  },
} satisfies Scenario

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
