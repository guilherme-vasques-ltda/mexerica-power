// #3999: replying in chat while a command is being prepared explains why its
// approval was superseded, even after the turn and command details fold away.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { fixtureRuntimeId } from './backend-log.ts'
import { client, must } from './binding-access-scenarios.ts'
import { artifacts, until } from './processes.ts'
import { send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'

/** Starts a Task on the fixture agent with Full Access off, through `nuphos_ask`. */
export async function askTask(stack: Stack, sessionId: string, prompt: string, runtimeId?: string) {
  const asked = await client(stack.apiUrl, stack.token)('POST', '/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'nuphos_ask',
      arguments: {
        team_id: stack.teamId,
        session_id: sessionId,
        prompt,
        full_access: false,
        runtime_id: runtimeId ?? (await fixtureRuntimeId(stack)),
        wait: false,
      },
    },
  })

  must(asked.status === 200, `the task to start, got ${asked.text}`)
}

export const approvalFeedbackScenarios: Scenario[] = [
  {
    name: 'a chat reply cancels the pending approval with visible retry guidance, without approving',
    run: async (page, stack) => {
      const sessionId = randomUUID()
      const prompt = 'Run a safe test command. E2E_PERMISSION_SHELL E2E_DELIVERY:approval-feedback'
      const runtimeId = await fixtureRuntimeId(stack)
      let release = stack.holdSessionOpening()

      try {
        // Named, so the new Task does not inherit the last one's model: checking that model
        // opens a session on the agent, which the hold above keeps waiting for about 110 s.
        await askTask(stack, sessionId, prompt, runtimeId)
        await page.getByRole('tab', { name: 'Jobs' }).click()
        await page
          .locator('[data-sidebar-row]')
          .filter({ hasText: 'Run a safe test' })
          .first()
          .click()
        await send(page, 'OK')
        await page.getByText('OK', { exact: true }).filter({ visible: true }).first().waitFor()
        release()
        release = () => {}
        const notice = page.getByRole('status').filter({
          hasText:
            'Not run: a new message cancelled the approval for "echo e2e". Ask again if you still want it.',
        })

        await notice.waitFor({ state: 'visible' })
        await until('the fixture to cancel instead of approve', async () => {
          const events = readFileSync(stack.acpLog, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line))
            .filter((event) => event.marker === 'E2E_DELIVERY:approval-feedback')

          must(
            !events.some((event) => event.event === 'permission-allow'),
            'ordinary OK not to approve the command',
          )

          return events.some((event) => event.event === 'permission-cancelled')
        })
        await page.evaluate(() => {
          document.documentElement.classList.remove('dark')
          document.documentElement.classList.add('light')
        })
        await page.screenshot({ path: `${artifacts}/approval-feedback-sent-light.png` })
        // Reload also reads the reason from the durable transcript, not only the live stream.
        await page.reload()
        await notice.waitFor({ state: 'visible' })
        await page
          .locator('[data-sidebar-row]')
          .filter({ hasText: 'Run a safe test' })
          .first()
          .waitFor({ state: 'visible' })
        await page.waitForTimeout(300)
        await page.screenshot({ path: `${artifacts}/approval-feedback-folded-light.png` })
        await send(page, 'Run the command again. E2E_PERMISSION_SHELL E2E_DELIVERY:approval-again')
        const approve = page.getByRole('button', { name: 'Approve once', exact: true }).last()

        await approve.waitFor({ state: 'visible' })
        await page.screenshot({ path: `${artifacts}/approval-feedback-again-light.png` })
        await page.getByRole('button', { name: 'Not now', exact: true }).last().click()
      } finally {
        release()
      }
    },
  },
]
