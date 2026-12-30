// Scenarios about a cloud computer (a Box) that instabox itself paused.
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { backendLines, backendLog } from './backend-log.ts'
import { inDatabase } from './database.ts'
import { instaboxMachines } from './instabox-stub.ts'
import { artifacts, until } from './processes.ts'
import { newTask, openComputers, send } from './ui.ts'

import type { StubMachine } from './instabox-stub.ts'
import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'

const NOTICE = 'Paused by the provider because it ran out of memory. It resumes when you use it.'
const KILL_REFUSED =
  "Its machine on instabox couldn't be stopped and may still be running. Check your team's instabox account."

/** Writes or removes a Box row as the backend keeps it: only the database can make one here. */
export function boxRow(mongoUri: string, row: Record<string, unknown> | { remove: string }) {
  inDatabase(
    mongoUri,
    `const row = JSON.parse(process.argv[2])
    const devices = db.collection('agent_devices')
    if (row.remove) await devices.deleteOne({ deviceId: row.remove })
    else await devices.insertOne({ ...row, lastSeenAt: new Date(), createdAt: new Date(), updatedAt: new Date() })`,
    JSON.stringify(row),
  )
}

export async function me(stack: Stack): Promise<string> {
  const response = await fetch(`${stack.apiUrl}/auth/me`, {
    headers: { authorization: `Bearer ${stack.token}` },
  })

  return ((await response.json()) as { id: string }).id
}

/** Writes a conversation bound to a runtime: the app cannot start one on a Box that is away. */
function conversationRow(mongoUri: string, row: Record<string, unknown>) {
  inDatabase(
    mongoUri,
    `await db.collection('agent_conversations').insertOne({ ...JSON.parse(process.argv[2]), createdAt: new Date(), updatedAt: new Date(), lastActiveAt: new Date() })`,
    JSON.stringify(row),
  )
}

/** A running Box of this person's, its machine on the stub instabox. `row` and `machine` add to
 *  or replace what they hold by default; `remove` takes both away again. */
export async function makeBox(
  stack: Stack,
  row: { label?: string; userId?: string; [field: string]: unknown } = {},
  machine: Partial<StubMachine> = {},
) {
  const deviceId = randomUUID()
  const sandboxId = `m_e2e_${deviceId.slice(0, 8)}`
  const label = row.label ?? `E2E Box ${deviceId.slice(0, 8)}`
  const userId = row.userId ?? (await me(stack))
  const stub: StubMachine = { id: sandboxId, state: 'running', operations: [], ...machine }

  instaboxMachines.set(sandboxId, stub)
  boxRow(stack.mongoUri, {
    deviceId,
    platform: 'linux',
    allowLocalExec: true,
    box: { provider: 'instabox', sandboxId, teamId: stack.teamId, createdBy: userId },
    access: [{ teamId: stack.teamId, everyone: false, userIds: [], managerIds: [] }],
    ...row,
    label,
    userId,
  })

  return {
    deviceId,
    sandboxId,
    label,
    userId,
    machine: stub,
    remove: () => {
      boxRow(stack.mongoUri, { remove: deviceId })
      instaboxMachines.delete(sandboxId)
    },
  }
}

export const boxScenarios: Scenario[] = [
  {
    name: 'a Box instabox paused for its host memory is logged as evicted and says why',
    run: async (page, stack) => {
      const credential = `nbx_e2e_${randomUUID()}`
      const { deviceId, sandboxId, label, machine, remove } = await makeBox(stack, {
        credentialHash: createHash('sha256').update(credential).digest('base64url'),
      })

      try {
        const from = backendLines()
        const host = new WebSocket(
          `${stack.apiUrl.replace(/^http/, 'ws')}/agent/devices/${deviceId}/runtime-tunnel`,
          { headers: { authorization: `Bearer ${credential}` } } as unknown as string[],
        )

        await new Promise((opened, failed) => {
          host.addEventListener('open', opened)
          host.addEventListener('error', failed)
        })
        host.send(JSON.stringify({ t: 'status', status: { agentInstances: true, agents: {} } }))
        // instabox pauses the machine for its host's memory; the frozen host's tunnel goes.
        Object.assign(machine, {
          state: 'suspended',
          operations: [
            {
              type: 'suspend',
              state: 'succeeded',
              trigger: 'memory_pressure',
              createdAt: new Date().toISOString(),
            },
          ],
        })
        host.close()
        await until('the eviction to be logged', async () =>
          backendLog(from).some(
            (line) =>
              line.includes('"event":"agent.box.evicted"') &&
              line.includes('"trigger":"memory_pressure"') &&
              line.includes(`"machine_id":"${sandboxId}"`),
          ),
        )

        await openComputers(page)
        await page.getByText(label).filter({ visible: true }).first().waitFor()
        await page.getByRole('status').filter({ hasText: NOTICE }).waitFor()
        // The cards fade in; the picture is taken once they have.
        await page.waitForTimeout(1_500)
        await page.screenshot({ path: join(artifacts, 'box-evicted-notice.png') })
        await page.getByText('Back to app', { exact: true }).click()
      } finally {
        remove()
      }
    },
  },
  {
    // #3733: a Box whose machine instabox would not kill could never be deleted. On the
    // deployment's account the machine is Nuphos's to clean up from the log (#4094), so the
    // owner is not sent to an instabox account they do not have.
    name: "a Box the deployment's instabox will not kill is still deleted, without sending its owner to instabox",
    // The refused kill is logged, as it should be.
    expected: /"event":"agent\.box\.kill_failed"/,
    run: async (page, stack) => {
      const { label, remove } = await makeBox(stack)

      try {
        const from = backendLines()

        await openComputers(page)
        const card = page.getByText(label, { exact: true })

        await card.first().waitFor()
        await page.getByRole('button', { name: `Manage ${label}` }).click()
        await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
        await page.getByRole('alertdialog').getByRole('button', { name: 'Delete computer' }).click()
        await card.first().waitFor({ state: 'detached' })
        await page.waitForTimeout(1_000)
        if (await page.getByText(KILL_REFUSED).count())
          throw new Error('A deployment-account Box sent its owner to an instabox account')
        await page.screenshot({ path: join(artifacts, 'box-delete-kill-refused.png') })
        if (!backendLog(from).some((line) => line.includes('"event":"agent.box.kill_failed"')))
          throw new Error('The refused kill was not logged')
        await page.getByText('Back to app', { exact: true }).click()
      } finally {
        remove()
      }
    },
  },
  {
    name: 'a conversation on a Box that is away says the send resumes it, and does not block the send',
    // The send does start the wake, which reaches the half this stack cannot run: the stub never
    // answers a start, so the wake gives up. The message still queues, which is the point.
    // Removing the Box at the end fails what waits on it, as it should; both are waited for here.
    expected:
      /"event":"agent\.box\.(?:heal|instabox)_failed".*Could not resume the computer|"event":"agent\.pending_messages\.queued_launch_failed".*no longer available/,
    run: async (page, stack) => {
      const from = backendLines()
      // A machine instabox has parked, and no host: exactly what an idle Box looks like. Its agent
      // is remembered while the computer is away, so the conversation still has one.
      const { deviceId, label, userId, remove } = await makeBox(
        stack,
        { agents: [{ provider: 'claude-code', signedIn: true }] },
        { state: 'suspended' },
      )
      const sessionId = `e2e-paused-box-${randomUUID()}`
      const title = `Paused Box chat ${deviceId.slice(0, 8)}`
      let sent = false

      conversationRow(stack.mongoUri, {
        sessionId,
        teamId: stack.teamId,
        userId,
        runtimeId: `local_${userId}_${deviceId}`,
        runtimeLabel: 'Claude Code',
        title,
      })
      try {
        await page.getByRole('tab', { name: 'Jobs' }).click()
        await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
        // The hint, not a red banner: the composer says the Box comes back when the message goes.
        await page
          .getByText(`${label} is paused. It resumes when you send.`)
          .first()
          .waitFor({ timeout: 30_000 })
        const sendButton = page.getByRole('button', { name: /^Send/ }).first()
        const reason = await sendButton.getAttribute('aria-label')

        if (reason !== 'Send')
          throw new Error(`the send to be free on a Box that is away, blocked with: ${reason}`)
        if (await page.getByRole('button', { name: 'Switch AI' }).count())
          throw new Error('a Box that is away offered Switch runtime')
        await page.waitForTimeout(1_000)
        await page.screenshot({ path: join(artifacts, 'box-paused-composer.png') })

        // The promise the hint makes: the message is taken and waits for the Box, instead of
        // being refused. Waking the machine itself is instabox's, and this instabox is a stub.
        const text = `Does this reach the Box ${deviceId.slice(0, 8)}?`

        await send(page, text)
        sent = true
        // It waits in the conversation for the Box instead of being refused.
        await page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 30_000 })
        if (await page.getByText('Its computer is offline').count())
          throw new Error('the send to a Box that is away was refused as offline')
        // The banner sits below the queued row without covering it (#4881).
        await page.waitForTimeout(1_000)
        const takeBack = await page.getByRole('button', { name: 'Take back' }).first().boundingBox()
        const banner = await page
          .locator('[data-composer-overlay][aria-hidden="false"]')
          .first()
          .boundingBox()

        if (!takeBack || !banner || banner.y + 1 < takeBack.y + takeBack.height)
          throw new Error(
            `the paused banner ${JSON.stringify(banner)} to start below the queued row's Take back ${JSON.stringify(takeBack)}`,
          )
        await page.screenshot({ path: join(artifacts, 'box-paused-queued.png') })
      } finally {
        // The conversation stays: Search's recent list asks for it again later, and a 404 then would
        // be charged to whichever scenario is running. Only the page leaves it.
        await newTask(page)
        const logged = (event: string, field: string) => async () =>
          backendLog(from).some(
            (line) => line.includes(`"event":"${event}"`) && line.includes(field),
          )

        if (sent)
          // The start is asked again after each 15 s without an answer, so this can pass a minute.
          await until(
            'the wake to give up',
            logged('agent.box.heal_failed', `"device_id":"${deviceId}"`),
            120_000,
          )
        remove()
        // The queued message is told it cannot run now, here rather than in the next scenario.
        if (sent)
          await until(
            'the queued message to fail without its Box',
            logged('agent.pending_messages.queued_launch_failed', `"session_id":"${sessionId}"`),
          )
      }
    },
  },
]

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
