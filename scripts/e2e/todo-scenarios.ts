// #4960: a Task's open notes and Inbox questions ride on each later turn as one Pending block,
// written by the real backend and read by the agent, and the block goes once both are cleared.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { must } from './binding-access-scenarios.ts'
import { artifacts } from './processes.ts'
import { runTriggeredTurn, taskWith } from './trigger-scenarios.ts'
import { newTask, send } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

const call = (name: string, args: Record<string, unknown>) =>
  `E2E_CALL ${name} ${JSON.stringify({ label: name, ...args })}`

/** Sends one turn and waits for the fixture agent's answer to it. */
async function turn(page: Page, text: string, marker: string) {
  await send(page, `${text} E2E_DELIVERY:${marker}`)
  await page.getByText(`ACK E2E_DELIVERY:${marker}`).waitFor()
}

export const todoScenarios: Scenario[] = [
  {
    name: "a Task's open to-dos and Inbox questions ride on its next turn as a Pending block",
    run: async (page, stack) => {
      const before = agentLog(stack).length
      const pendingOf = (marker: string) =>
        agentLog(stack)
          .slice(before)
          .find((entry) => entry.event === 'start' && entry.marker === marker)

      await newTask(page)
      await turn(page, 'Prepare draft tracking', 'todo-home')
      await turn(
        page,
        [
          'Track the draft',
          call('todos', { action: 'add', title: 'Ship the E2E draft' }),
          call('request_user_decision', {
            category: 'approval',
            question: 'Publish the E2E draft?',
            body: 'It is ready.',
            options: ['Publish', 'Wait'],
          }),
        ].join('\n'),
        'todo-add',
      )
      const session = pendingOf('E2E_DELIVERY:todo-add')?.sessionId

      must(Boolean(session), 'the turn opening the question and to-do to start')
      const calls = (name: string) =>
        agentLog(stack)
          .slice(before)
          .filter(
            (entry) =>
              entry.sessionId === session && entry.event === 'called' && entry.name === name,
          )
      const todoId = /([0-9a-f]{24})/.exec(JSON.stringify(calls('todos')[0]?.result))?.[1]
      const asked = JSON.stringify(calls('request_user_decision')[0]?.result)
      const requestId = /(nuphos-[0-9a-f-]{36})/.exec(asked)?.[1]

      must(Boolean(todoId), `todos add to return an id, got ${JSON.stringify(calls('todos'))}`)
      must(Boolean(requestId), `the question to be asked, got ${asked}`)

      const task = await taskWith(stack, 'E2E_DELIVERY:todo-home')

      // A trigger wakes the agent without answering the question on the person's behalf.
      await runTriggeredTurn(stack, task, 'Carry on E2E_DELIVERY:todo-next', 'todo-next')
      const next = pendingOf('E2E_DELIVERY:todo-next')?.pending

      writeFileSync(join(artifacts, 'todo-pending-line.txt'), next ?? '(none)')
      must(
        next ===
          `Pending: inbox 1 (oldest <1h), todos 1 (oldest <1h).\n- ${String(todoId)} (<1h): Ship the E2E draft`,
        `the next turn to carry the Pending block, got ${String(next)}`,
      )

      await runTriggeredTurn(
        stack,
        task,
        [
          'Wrap up',
          call('todos', { action: 'list' }),
          call('todos', { action: 'done', id: todoId }),
          call('withdraw_user_decision', { requestId }),
          'E2E_DELIVERY:todo-done',
        ].join('\n'),
        'todo-done',
      )
      const listed = JSON.stringify(calls('todos').at(-2)?.result)
      const withdrawn = JSON.stringify(calls('withdraw_user_decision')[0]?.result)

      must(listed.includes('Ship the E2E draft'), `list to show the to-do, got ${listed}`)
      must(withdrawn.includes('withdrawn'), `the agent to withdraw the question, got ${withdrawn}`)
      await turn(page, 'Anything left?', 'todo-clear')
      const cleared = pendingOf('E2E_DELIVERY:todo-clear')?.pending

      must(cleared === undefined, `no Pending block once both are cleared, got ${String(cleared)}`)
    },
  },
]
