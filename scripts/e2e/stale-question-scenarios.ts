// #3470: a question says when the agent last rewrote it, and leaves when the thread it is about is archived.
import { agentLog } from './agent-log.ts'
import { client, must } from './binding-access-scenarios.ts'
import { busyAnswerScenarios } from './busy-answer-scenarios.ts'
import { todoScenarios } from './todo-scenarios.ts'
import { runTriggeredTurn, taskWith } from './trigger-scenarios.ts'
import { artifacts, until } from './processes.ts'
import { newTask, send } from './ui.ts'
import { withdrawnConnectScenarios } from './withdrawn-connect-scenarios.ts'

import type { Scenario } from './ui.ts'

type Listed = { conversations: { inputRequests?: { id: string; updatedAt?: string }[] }[] }

const QUESTION = 'Keep the E2E about-kid thread running?'
const PLAN_QUESTION = 'Approve the E2E withdraw-kid plan?'

/** Every answer the fixture agent got from `name` through E2E_CALL, oldest first. */
const answers = (stack: Parameters<Scenario['run']>[1], name: string) =>
  agentLog(stack)
    .filter((entry) => entry.event === 'called' && entry.name === name)
    .map((entry) => JSON.stringify(entry.result))

/** `name` called through E2E_CALL with `args`; waits for the turn marked `marker` to end. */
async function callAndWait(
  page: Parameters<Scenario['run']>[0],
  stack: Parameters<Scenario['run']>[1],
  name: string,
  args: Record<string, unknown>,
  marker: string,
  triggeredSession?: string,
) {
  const delivery = `E2E_DELIVERY:${marker}`
  const before = agentLog(stack).length
  const message = `Do it E2E_CALL ${name} ${JSON.stringify(args)} ${delivery}`

  if (triggeredSession) {
    await runTriggeredTurn(stack, triggeredSession, message, marker)
  } else {
    await send(page, message)
    await page.getByText(`ACK ${delivery}`).waitFor()
  }
  const entries = agentLog(stack).slice(before)
  const turn = entries.find((entry) => entry.event === 'start' && entry.marker === delivery)
  const call = entries.find(
    (entry) =>
      entry.event === 'called' && entry.name === name && entry.sessionId === turn?.sessionId,
  )

  must(Boolean(call), `the turn ${marker} to call ${name}`)

  return JSON.stringify(call!.result)
}

const WITHDRAWN =
  'If the cleanup still leaves the disk above 85%, may I remove the old test runtime?'

export const staleQuestionScenarios: Scenario[] = [
  {
    name: 'a question its agent withdrew says so on its card, even in the latest reply',
    run: async (page) => {
      const ask = {
        label: 'Ask',
        category: 'approval',
        question: WITHDRAWN,
        body: 'The demo disk has 31 GB free, 87% used. The old runtime takes 8 GB.',
        options: ['Remove it when needed', 'Keep it', 'Keep it, I will name a backup'],
      }

      await newTask(page)
      // Asked and withdrawn in one turn, the call kept as a step as a real runtime keeps it.
      await send(
        page,
        `Clean up E2E_SHOWN E2E_CALL request_user_decision ${JSON.stringify(ask)} E2E_RECHECK E2E_DELIVERY:withdrawn`,
      )
      await page.getByText('ACK E2E_DELIVERY:withdrawn').waitFor()
      const card = page.locator(`[data-decision-question="${WITHDRAWN}"]:visible`)
      const closed = card.getByText(
        'This question is no longer open. It was answered elsewhere or withdrawn.',
      )

      await closed.waitFor()
      const disabled = await card
        .getByRole('button')
        .evaluateAll((buttons) => buttons.map((b) => (b as HTMLButtonElement).disabled))

      must(
        disabled.length === 3 && disabled.every(Boolean),
        `its three options disabled, got ${JSON.stringify(disabled)}`,
      )
      await page.evaluate(() => {
        document.documentElement.classList.remove('dark')
        document.documentElement.classList.add('light')
      })
      await card.screenshot({ path: `${artifacts}/withdrawn-card.png` })
      await page.screenshot({ path: `${artifacts}/withdrawn-card-chat.png` })
      // Still closed, and still saying why, once a later turn follows it.
      await send(page, 'Thanks E2E_DELIVERY:withdrawn-after')
      await page.getByText('ACK E2E_DELIVERY:withdrawn-after').waitFor()
      await closed.waitFor()
    },
  },
  {
    name: 'an edited question says so in the Inbox, and leaves once the thread it is about is archived',
    run: async (page, stack) => {
      const owner = client(stack.apiUrl, stack.token)
      const open = async () => {
        const listed = await owner(
          'GET',
          `/agent/conversations?teamId=${stack.teamId}&pendingDecision=true`,
        )

        must(listed.status === 200, `the Inbox list to answer 200, got ${listed.status}`)

        return (listed.body as Listed).conversations.flatMap((row) => row.inputRequests ?? [])
      }

      await newTask(page)
      // A thread's prompt names its parent by title, the first message: keep E2E_CALL out of it,
      // or the thread would run the parent's escaped call too.
      await send(page, 'Plan the about-kid work E2E_DELIVERY:about-plan')
      await page.getByText('ACK E2E_DELIVERY:about-plan').waitFor()
      const parent = await taskWith(stack, 'E2E_DELIVERY:about-plan')
      const start = {
        label: 'Start',
        title: 'E2E about kid',
        prompt: 'Reply E2E_DELIVERY:about-kid',
      }

      const child = await callAndWait(page, stack, 'create_thread', start, 'about-start')
      const threadId = /threadId[\\": ]*([0-9a-f-]{36})/.exec(child)?.[1]

      must(Boolean(threadId), 'create_thread to return a threadId')
      const ask = {
        label: 'Ask',
        category: 'preference',
        question: QUESTION,
        body: 'It has not reported yet.',
        options: ['Keep', 'Stop'],
        about: [threadId],
      }

      const asked = await callAndWait(page, stack, 'request_user_decision', ask, 'about-ask')
      // The tool's text pretty-prints its JSON (`"requestId": "nuphos-…"`): match the id itself.
      const requestId = /(nuphos-[0-9a-f-]{36})/.exec(asked)?.[1]

      must(Boolean(requestId), `request_user_decision to return a requestId, got ${asked}`)
      must(
        (await open()).some((request) => request.id === requestId),
        'the new question to be open before the edit',
      )
      const correct = { label: 'Correct', requestId, body: 'It finished half of the work.' }

      // A human composer message answers plain questions; let the agent continue on a trigger.
      const updated = await callAndWait(
        page,
        stack,
        'update_user_decision',
        correct,
        'about-edit',
        parent,
      )
      const edited = (await open()).find((request) => request.id === requestId)

      must(
        Boolean(edited?.updatedAt),
        `the edit to be stamped, tool reply ${updated}; Inbox record ${JSON.stringify(edited)}`,
      )

      await page.getByRole('tab', { name: 'Inbox' }).click()
      await page.locator('[data-inbox-question]', { hasText: QUESTION }).click()
      await page
        .getByText(/^Edited /)
        .first()
        .waitFor()
      await page.emulateMedia({ colorScheme: 'light' })
      await page.screenshot({ path: `${artifacts}/inbox-question-edited-light.png` })
      await page.emulateMedia({ colorScheme: null })

      // Archived the way the app's Archive action does it.
      const archived = await owner('PATCH', `/agent/conversations/${String(threadId)}/archive`, {
        teamId: stack.teamId,
        archived: true,
      })

      must(archived.status === 200, `the thread to be archived, got ${archived.text}`)
      await until('the question about the archived thread to leave the Inbox', async () =>
        (await open()).every((request) => request.id !== requestId),
      )
    },
  },
  {
    // #3753: the conversation a question is about may withdraw it, though only its asker corrects it.
    name: 'the thread a question is about withdraws it from the Inbox; an unrelated thread cannot',
    run: async (page, stack) => {
      const owner = client(stack.apiUrl, stack.token)
      const open = async () => {
        const listed = await owner(
          'GET',
          `/agent/conversations?teamId=${stack.teamId}&pendingDecision=true`,
        )

        must(listed.status === 200, `the Inbox list to answer 200, got ${listed.status}`)

        return (listed.body as Listed).conversations.flatMap((row) => row.inputRequests ?? [])
      }

      await newTask(page)
      await send(page, 'Plan the withdraw-kid work E2E_DELIVERY:withdraw-plan')
      await page.getByText('ACK E2E_DELIVERY:withdraw-plan').waitFor()
      const parent = await taskWith(stack, 'E2E_DELIVERY:withdraw-plan')
      const kid = {
        label: 'Start',
        title: 'E2E withdraw kid',
        prompt: 'Reply E2E_DELIVERY:withdraw-kid',
      }

      const child = await callAndWait(page, stack, 'create_thread', kid, 'withdraw-start')
      const kidId = /threadId[\\": ]*([0-9a-f-]{36})/.exec(child)?.[1]

      must(Boolean(kidId), 'create_thread to return the kid threadId')
      const ask = {
        label: 'Ask',
        category: 'approval',
        question: PLAN_QUESTION,
        body: 'The kid thread runs the plan.',
        options: ['Approve', 'Reject'],
        about: [kidId],
      }

      const asked = await callAndWait(page, stack, 'request_user_decision', ask, 'withdraw-ask')
      const requestId = /(nuphos-[0-9a-f-]{36})/.exec(asked)?.[1]

      must(Boolean(requestId), `request_user_decision to return a requestId, got ${asked}`)
      must(
        (await open()).some((request) => request.id === requestId),
        'the new question to be open before another thread tries to withdraw it',
      )
      const withdraw = JSON.stringify({ label: 'Withdraw', requestId })
      const correct = JSON.stringify({
        label: 'Correct',
        requestId,
        question: 'Approve a new plan?',
      })
      const withdrawn = answers(stack, 'withdraw_user_decision').length
      const corrected = answers(stack, 'update_user_decision').length
      // A thread the question is not about tries first: it stays open.
      const other = {
        label: 'Start other',
        title: 'E2E unrelated kid',
        prompt: `Reply E2E_DELIVERY:withdraw-other\nE2E_CALL withdraw_user_decision ${withdraw}`,
      }

      await callAndWait(page, stack, 'create_thread', other, 'withdraw-other-start', parent)
      await until(
        'the unrelated thread to try withdrawing',
        async () => answers(stack, 'withdraw_user_decision').length > withdrawn,
      )
      must(
        answers(stack, 'withdraw_user_decision')[withdrawn]!.includes('No open question'),
        `an unrelated thread to be refused, got ${answers(stack, 'withdraw_user_decision')[withdrawn]}`,
      )
      must(
        (await open()).some((request) => request.id === requestId),
        'the question to stay open after the unrelated thread tried',
      )
      // The thread it is about cannot correct it, but withdraws it.
      const tell = {
        label: 'Tell kid',
        threadId: kidId,
        prompt: `Drop it E2E_DELIVERY:withdraw-kid-drop\nE2E_CALL update_user_decision ${correct}\nE2E_CALL withdraw_user_decision ${withdraw}`,
      }

      await callAndWait(page, stack, 'send_message_to_thread', tell, 'withdraw-tell', parent)
      await until(
        'the kid thread to withdraw it',
        async () => answers(stack, 'withdraw_user_decision').length > withdrawn + 1,
      )
      const update = answers(stack, 'update_user_decision')[corrected] ?? ''
      const kidWithdraw = answers(stack, 'withdraw_user_decision')[withdrawn + 1]!

      must(update.includes('No open question'), `the kid's correction to be refused, got ${update}`)
      must(kidWithdraw.includes('withdrawn'), `the kid to withdraw it, got ${kidWithdraw}`)
      await until('the withdrawn question to leave the Inbox', async () =>
        (await open()).every((request) => request.id !== requestId),
      )
      // The Inbox tab hides the composer, so it is opened only once the threads are done.
      await page.getByRole('tab', { name: 'Inbox' }).click()
      await page
        .locator('[data-inbox-question]', { hasText: PLAN_QUESTION })
        .waitFor({ state: 'detached' })
      await page.emulateMedia({ colorScheme: 'light' })
      await page.screenshot({ path: `${artifacts}/inbox-question-withdrawn-by-about-light.png` })
      await page.emulateMedia({ colorScheme: null })
    },
  },
  ...busyAnswerScenarios,
  ...todoScenarios,
  ...withdrawnConnectScenarios,
]
