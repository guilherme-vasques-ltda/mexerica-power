// #3963: list_agent_runtimes lists the agents on the owner's own computer, so a thread can run there.
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { inDatabase } from './database.ts'
import { laptopOnline } from './laptop-fixture.ts'
import { artifacts } from './processes.ts'
import { newTask, send } from './ui.ts'

import type { Scenario } from './ui.ts'

export const threadRuntimeScenarios: Scenario[] = [
  {
    name: "list_agent_runtimes lists the agents on the owner's own computer",
    run: async (page, stack) => {
      // A computer of the stack's person with a signed-in Claude Code, as its Desktop reports it.
      const deviceId = randomUUID()
      const goOffline = await laptopOnline(stack, {
        owner: { token: stack.token, deviceId, label: 'E2E own Mac' },
      })

      try {
        const before = agentLog(stack).length
        const args = { label: 'List the agents' }

        await newTask(page)
        await send(
          page,
          `List E2E_CALL list_agent_runtimes ${JSON.stringify(args)} E2E_DELIVERY:runtimes`,
        )
        await page.getByText('ACK E2E_DELIVERY:runtimes').waitFor()
        const answer = JSON.stringify(
          agentLog(stack)
            .slice(before)
            .find((entry) => entry.event === 'called')?.result,
        )

        writeFileSync(join(artifacts, 'list-agent-runtimes.json'), answer)
        if (!answer.includes(`_${deviceId}`))
          throw new Error(`The computer ${deviceId} is not listed: ${answer}`)
      } finally {
        goOffline()
        inDatabase(
          stack.mongoUri,
          "await db.collection('agent_devices').deleteOne({ deviceId: process.argv[2] })",
          deviceId,
        )
      }
    },
  },
]
