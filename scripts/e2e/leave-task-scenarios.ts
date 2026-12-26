// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A teammate's Task, hidden from your own list without archiving it for them (#3681).
// The teammate sets things up through the API; the signed-in person leaves in the app.
import { randomUUID } from 'node:crypto'

import { joinTeam } from './dashboard-scenarios.ts'
import { laptopOnline } from './laptop-fixture.ts'
import { bothMenus, listed, rest, rowOf, stillGoneAfterReload } from './leave-helpers.ts'
import { artifacts, until } from './processes.ts'
import { invite, myId as me, onLaptop, say, sharedTask } from './shared-task-helpers.ts'

import type { Stack } from './stack.ts'
import { openJobs } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

const TASK = 'E2E shared Task to leave'
const PRIVATE_TASK = 'E2E private Task to leave'
const LAPTOP = 'e2e-leave-task-laptop'

/** Leaves the teammate's Task from its row, once Cancel has backed out; gone for me only. */
async function leaveFromRow(
  page: Page,
  stack: Stack,
  ownerToken: string,
  { sessionId, title, shot }: { sessionId: string; title: string; shot?: string },
) {
  const row = rowOf(page, title)

  await row.waitFor({ timeout: 30_000 })
  const offered = shot ? await bothMenus(page, row, title, shot) : []

  // Both menus offer Leave and Archive, with job lifecycle actions between them.
  if (shot && (!offered.includes('Leave job') || !offered.includes('Archive Job')))
    throw new Error(`A teammate's Task offers ${offered.join(', ')}`)
  const ask = page.getByRole('alertdialog', { name: 'Leave this job?' })
  const choose = async () => {
    if (!(await page.getByRole('menuitem').count())) await row.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Leave job' }).click()
    await ask.waitFor()
  }

  await choose()
  if (shot) await page.screenshot({ path: `${artifacts}/${shot}-confirm.png` })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await ask.waitFor({ state: 'detached' })
  await row.waitFor()
  await choose()
  await ask.getByRole('button', { name: 'Leave job' }).click()
  await row.waitFor({ state: 'detached', timeout: 15_000 })
  if (shot) await page.screenshot({ path: `${artifacts}/${shot}-gone.png` })
  await until('the server to drop the Task from my shared list', async () =>
    (await listed(stack, stack.token, 'shared')).every((id) => id !== sessionId),
  )
  // Its owner still has it, not archived.
  if (!(await listed(stack, ownerToken, 'mine')).includes(sessionId))
    throw new Error('The owner lost the Task when a teammate left it')
}

export const leaveTaskScenarios: Scenario[] = [
  {
    name: "a teammate's Task is left from its row's two menus after a confirmation, only for you",
    // My message waits for the offline computer, and the private Task refuses and hides itself.
    expected:
      /"event":"agent\.pending_messages\.queued_launch_failed".*"error":"The computer running this agent is offline\. Open Nuphos on it with the local agent turned on\."|"error_code":"conversation_read_only"|"path":"\/agent\/conversations\/[\w-]+","status":404/,
    run: async (page, stack) => {
      const teammate = await joinTeam(stack, 'task-owner')
      const myId = await me(stack)
      // On the teammate's computer, which I may use.
      const usable = await sharedTask(stack, teammate.token, TASK)
      const goOffline = await laptopOnline(stack, {
        owner: { token: teammate.token, deviceId: LAPTOP, label: `E2E ${LAPTOP}` },
      })
      const rejoin = randomUUID()

      try {
        await rest(stack, teammate.token)(
          'PUT',
          `/agent/devices/${LAPTOP}/share?teamId=${stack.teamId}`,
          { level: 'full', everyone: false, userIds: [myId], managerIds: [] },
        )
        onLaptop(stack, usable, teammate.id, LAPTOP)
        await rest(stack, teammate.token)('PATCH', `/agent/conversations/${usable}/access`, {
          teamId: stack.teamId,
          generalAccess: 'view',
        })
        await invite(stack, teammate.token, usable, myId)
        // On no computer of mine to use, and private: leaving it ends my access.
        const closed = await sharedTask(stack, teammate.token, PRIVATE_TASK)

        await invite(stack, teammate.token, closed, myId)
        // Offline from here, so my message waits for the computer rather than running.
        goOffline()
        // Each reload loads the app's modules again, so the scenario reloads only twice.
        await page.reload()
        await openJobs(page)
        await leaveFromRow(page, stack, teammate.token, {
          sessionId: usable,
          title: TASK,
          shot: 'leave-task',
        })
        await leaveFromRow(page, stack, teammate.token, { sessionId: closed, title: PRIVATE_TASK })
        const refused = await say(stack, closed, teammate.token, 'Let me back E2E_DELIVERY:closed')

        if (refused < 400)
          throw new Error(`My message in a Task I lost was taken: ${String(refused)}`)
        const read = await fetch(
          `${stack.apiUrl}/agent/conversations/${closed}?teamId=${stack.teamId}`,
          { headers: { authorization: `Bearer ${stack.token}` } },
        )

        if (read.ok) throw new Error('I can still read a private Task after leaving it')
        // I may still reply in the other, so speaking in it joins me again, as the dialog says.
        const accepted = await say(
          stack,
          usable,
          teammate.token,
          'Back again E2E_DELIVERY:leave-task-rejoin',
          { id: rejoin },
        )

        if (accepted < 200 || accepted >= 300)
          throw new Error(`My return message was refused: ${String(accepted)}`)
        try {
          await until('the new message to bring the Task back to my shared list', async () =>
            (await listed(stack, stack.token, 'shared')).includes(usable),
          )
          if ((await listed(stack, stack.token, 'shared')).includes(closed))
            throw new Error('A private Task I may not use came back')
        } finally {
          await rest(stack, stack.token)(
            'DELETE',
            `/agent/conversations/${usable}/queue/${rejoin}?teamId=${stack.teamId}`,
          )
        }
        // After the sidebar reads the server again: the one I rejoined is back, the other stays gone.
        await stillGoneAfterReload(page, 'Jobs', PRIVATE_TASK)
        await rowOf(page, TASK).waitFor({ timeout: 30_000 })
        await page.screenshot({ path: `${artifacts}/leave-task-rejoined.png` })
      } finally {
        goOffline()
        await rest(stack, teammate.token)('DELETE', `/agent/devices/${LAPTOP}`)
      }
      // Nothing of mine is left waiting: dropped later, it would note so in the Task and move its
      // row under a later scenario's pointer (#3910).
      const { messages } = await rest(stack, teammate.token)<{ messages: unknown[] }>(
        'GET',
        `/agent/conversations/${usable}/queue?teamId=${stack.teamId}`,
      )

      if (messages.length > 0) throw new Error(`${String(messages.length)} message(s) still wait`)
    },
  },
]
