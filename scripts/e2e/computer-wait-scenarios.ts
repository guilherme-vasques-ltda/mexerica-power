// MEP-796, live: a send held for an offline computer, from the Desktop app to the real runtime
// and back. Each check reads what the agent ran, so a send that runs twice, or not at all,
// fails here whatever the app shows.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { inDatabase } from './agent-sign-in-scenarios.ts'
import {
  OFFLINE_MS,
  backendLog,
  check,
  clearComposer,
  conversationWith,
  dropAck,
  holdFromComposer,
  holdWithFile,
  marker,
  pause,
  sendWhenOnline,
  startIndex,
  starts,
  statusOf,
  upload,
  waitIdOf,
  whileOffline,
} from './computer-wait-steps.ts'
import { artifacts, until } from './processes.ts'
import { newTask, pickAgent, send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Page } from '@playwright/test'

export const computerWaitScenarios: {
  name: string
  run: (page: Page, stack: Stack) => Promise<void>
}[] = [
  {
    name: 'held while the computer is offline, sent once when it is back, in the order sent',
    run: async (page, stack) => {
      await newTask(page)
      await pickAgent(page, 'E2E fixture agent')
      await send(page, `Before the computer goes ${marker('before')}`)
      await page.getByText(`ACK ${marker('before')}`).waitFor()
      const ids: string[] = []

      await whileOffline(stack, async () => {
        await holdFromComposer(page, `First held ${marker('held-a')}`)
        await holdFromComposer(page, `Second held ${marker('held-b')}`)
        ids.push(await waitIdOf(stack, 'held-a'), await waitIdOf(stack, 'held-b'))
        await page.screenshot({ path: join(artifacts, 'computer-wait-held.png') })
        check('nothing held reached the agent while offline', starts(stack, 'held-a').length === 0)
      })
      await page.getByText(`ACK ${marker('held-a')}`).waitFor({ timeout: OFFLINE_MS })
      await page.getByText(`ACK ${marker('held-b')}`).waitFor({ timeout: OFFLINE_MS })
      await page.screenshot({ path: join(artifacts, 'computer-wait-delivered.png') })
      check(
        'held sends ran in the order they were sent',
        startIndex(stack, 'held-a') < startIndex(stack, 'held-b'),
      )
      // Another reconnect must not send them again.
      await stack.restartAgentHost()
      await pause(15_000)
      check(
        'each held send ran exactly once',
        starts(stack, 'held-a').length === 1 && starts(stack, 'held-b').length === 1,
        `a=${String(starts(stack, 'held-a').length)} b=${String(starts(stack, 'held-b').length)}`,
      )
      check(
        'both held records say dispatched',
        ids.every((id) => id && statusOf(stack, id) === 'dispatched'),
        ids.map((id) => statusOf(stack, id)).join(','),
      )
    },
  },
  {
    name: 'an acknowledgement lost after the computer took the prompt is reconciled, never resent',
    run: async (page, stack) => {
      let id = ''

      await whileOffline(stack, async () => {
        await holdFromComposer(page, `Lost ack ${marker('lost-ack')}`)
        id = await waitIdOf(stack, 'lost-ack')
        writeFileSync(dropAck, '')
      })
      await until(
        'the agent to run the held send',
        async () => starts(stack, 'lost-ack').length > 0,
        OFFLINE_MS,
      )
      await until(
        'the backend to reconcile the lost acknowledgement',
        async () => statusOf(stack, id) === 'dispatched',
        OFFLINE_MS,
      )
      check(
        'the acknowledgement was dropped',
        backendLog().includes('[e2e] dropped one prompt_accepted'),
      )
      // The log is written a moment after the record.
      const reconciled = () =>
        backendLog()
          .split('\n')
          .some(
            (line) =>
              line.includes('agent.computer_wait.reconciled') &&
              line.includes(id) &&
              line.includes('"receipt":"accepted"'),
          )

      await until('the reconciliation to be logged', async () => reconciled(), 30_000).catch(
        () => {},
      )
      check(
        'the computer answered the receipt: accepted, so dispatched without resending',
        reconciled(),
      )
      await page.getByText(`ACK ${marker('lost-ack')}`).waitFor({ timeout: OFFLINE_MS })
      await stack.restartAgentHost()
      await pause(15_000)
      check(
        'the send with a lost acknowledgement ran exactly once',
        starts(stack, 'lost-ack').length === 1,
        `runs=${String(starts(stack, 'lost-ack').length)}`,
      )
    },
  },
  {
    name: 'a cancelled hold never runs, and its text comes back as a draft',
    run: async (page, stack) => {
      await whileOffline(stack, async () => {
        await holdFromComposer(page, `Cancel me ${marker('cancel')}`)
        const id = await waitIdOf(stack, 'cancel')

        await page.getByRole('button', { name: 'Cancel wait' }).last().click()
        const card = page.getByRole('alert').filter({ hasText: marker('cancel') })

        await card.getByText('Cancelled').waitFor({ timeout: OFFLINE_MS })
        await card.getByRole('button', { name: 'Prepare a draft to resend' }).click()
        await page
          .getByRole('textbox', { name: 'Message' })
          .filter({ hasText: marker('cancel') })
          .waitFor()
        await page.screenshot({ path: join(artifacts, 'computer-wait-cancel-draft.png') })
        check('the cancelled record says cancelled', statusOf(stack, id) === 'cancelled')
        await clearComposer(page)
      })
      await sendWhenOnline(page, `After the cancel ${marker('after-cancel')}`, 'after-cancel')
      await pause(5_000)
      check('the cancelled send never reached the agent', starts(stack, 'cancel').length === 0)
    },
  },
  {
    name: 'a hold past its deadline expires on the server and never runs',
    run: async (page, stack) => {
      await whileOffline(stack, async () => {
        await holdFromComposer(page, `Expire me ${marker('expire')}`)
        const id = await waitIdOf(stack, 'expire')

        inDatabase(
          stack.mongoUri,
          `await db.collection('mexerica_computer_waits').updateOne({ _id: process.argv[2] }, { $set: { expiresAt: new Date(Date.now() - 1000) } })`,
          id,
        )
        const card = page.getByRole('alert').filter({ hasText: marker('expire') })

        await card.getByText('The 24-hour wait has expired').waitFor({ timeout: OFFLINE_MS })
        await page.screenshot({ path: join(artifacts, 'computer-wait-expired.png') })
        check('the expired record says expired', statusOf(stack, id) === 'expired')
      })
      await sendWhenOnline(page, `After the expiry ${marker('after-expire')}`, 'after-expire')
      await pause(5_000)
      check('the expired send never reached the agent', starts(stack, 'expire').length === 0)
    },
  },
  {
    name: 'files held with a send reach the agent once, and come back with a cancelled draft',
    run: async (page, stack) => {
      const conversation = conversationWith(stack, 'before')

      if (!conversation) throw new Error('The conversation of the first scenario is not stored')
      const keep = await upload(stack, 'held-run.txt', 'kept for the computer')
      const draft = await upload(stack, 'held-draft.txt', 'back in the composer')

      await whileOffline(stack, async () => {
        // Held from the app first, so it reads the queue while the computer is away.
        await holdFromComposer(page, `Files lead ${marker('files-lead')}`)
        await holdWithFile(stack, conversation, `With a file ${marker('files-run')}`, {
          groupId: keep,
          fileName: 'held-run.txt',
          wire: 'data-attachment',
        })
        await holdWithFile(stack, conversation, `Draft file ${marker('files-draft')}`, {
          groupId: draft,
          fileName: 'held-draft.txt',
        })
        const row = page.locator(`div[title="Draft file ${marker('files-draft')}"]`)

        await row.getByRole('button', { name: 'Cancel wait' }).click({ timeout: OFFLINE_MS })
        const card = page.getByRole('alert').filter({ hasText: marker('files-draft') })

        await card
          .getByRole('button', { name: 'Prepare a draft to resend' })
          .click({ timeout: OFFLINE_MS })
        await page.getByText('held-draft.txt').first().waitFor()
        await page.screenshot({ path: join(artifacts, 'computer-wait-file-draft.png') })
        check(
          'the cancelled send’s file came back into the composer',
          (await page.getByText('held-draft.txt').count()) > 0,
        )
        await clearComposer(page)
        // The restored file leaves with the draft, so it rides on nothing sent later.
        for (const remove of await page.getByRole('button', { name: /^Remove/ }).all())
          await remove.click().catch(() => {})
      })
      await page.getByText(`ACK ${marker('files-run')}`).waitFor({ timeout: OFFLINE_MS })
      await pause(10_000)
      const run = starts(stack, 'files-run')

      check(
        'the held send with a file ran exactly once',
        run.length === 1,
        `runs=${String(run.length)}`,
      )
      check(
        'the agent received the held file',
        (run[0]?.files ?? []).some((file) => file.includes('held-run.txt')),
        JSON.stringify(run[0]?.files ?? []),
      )
      check('the cancelled send with a file never ran', starts(stack, 'files-draft').length === 0)
    },
  },
  {
    name: 'an ordinary queued message waiting for its offline computer is promoted to a 24-hour hold',
    run: async (page, stack) => {
      // Queued the ordinary way behind a running turn, then the computer goes away.
      await send(page, `Keep working E2E_HOLD ${marker('promo-busy')}`)
      await until(
        'the agent to start the long turn',
        async () => starts(stack, 'promo-busy').length > 0,
      )
      await send(page, `Promote me ${marker('promo')}`)
      const row = page.locator(`div[title="Promote me ${marker('promo')}"]`)

      await row.waitFor({ timeout: OFFLINE_MS })
      let id = ''

      await whileOffline(stack, async () => {
        await row.getByText('The computer is offline').waitFor({ timeout: OFFLINE_MS })
        await row.getByRole('button', { name: 'Wait up to 24 hours' }).click()
        await row
          .getByRole('status')
          .filter({ hasText: 'Sends automatically' })
          .waitFor({ timeout: OFFLINE_MS })
        await page.screenshot({ path: join(artifacts, 'computer-wait-promoted.png') })
        id = await waitIdOf(stack, 'promo')
        check('the promoted message is held', statusOf(stack, id) === 'waiting')
      })
      // The interrupted turn's unanswered message rides along, E2E_HOLD with it: no reply comes.
      await until(
        'the agent to run the promoted send',
        async () => starts(stack, 'promo').length > 0,
        OFFLINE_MS,
      )
      await pause(10_000)
      check(
        'the promoted send ran exactly once',
        starts(stack, 'promo').length === 1,
        `runs=${String(starts(stack, 'promo').length)}`,
      )
      check('the promoted record says dispatched', statusOf(stack, id) === 'dispatched')
    },
  },
  {
    name: 'a first message held from a new task opens its conversation and runs once',
    run: async (page, stack) => {
      await newTask(page)
      await pickAgent(page, 'E2E fixture agent')
      await whileOffline(stack, async () => {
        await holdFromComposer(page, `First message held ${marker('first')}`)
        await page.screenshot({ path: join(artifacts, 'computer-wait-first-message.png') })
        await until(
          'the server to open the held first message’s conversation',
          async () => conversationWith(stack, 'first') !== null,
        )
        check('the server opened the conversation for the held first message', true)
      })
      await page.getByText(`ACK ${marker('first')}`).waitFor({ timeout: OFFLINE_MS })
      await pause(10_000)
      check(
        'the held first message ran exactly once',
        starts(stack, 'first').length === 1,
        `runs=${String(starts(stack, 'first').length)}`,
      )
    },
  },
]
