// Mexerica: Does it really help, in a skill's details. A simulated AI connected by key answers with
// the skill and without it, so what is sent, and when, is read where it arrives.
import { must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { startKeyAi } from './key-ai-stub.ts'
import { keyModels, signInPi } from './pi-sign-in.ts'
import { until } from './wikis-app-open.ts'

import type { AreaContext } from './app-areas-steps.ts'
import type { Json } from './run-pi-common.ts'

const SKILL = 'e2e-receipt'
/** Only in the text of the skill. */
const INSIDE = 'SKILL-SAYS-TANGERINE'
const HELPED = 'This answer followed the shop rules.'
const PLAIN = 'This answer guessed.'
const REQUESTS = ['Write a receipt for Ana', 'Write a receipt for Beto', 'Write a receipt for Caio']

/** A key of this person on the Pi of the installed app, answered by this test alone. */
export async function connectTrialAi({ server }: AreaContext) {
  const { as, stack } = server
  const ai = await startKeyAi(['first'])
  const { runtimes } = (await as('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as Json
  const pi = (runtimes as Json[]).find((r) => r.provider === 'pi' && r.local?.mexericaAi)

  ai.script.say = (conversation) => (conversation.includes(INSIDE) ? HELPED : PLAIN)
  must(Boolean(pi), 'the Pi of the installed app')
  await signInPi(as, stack.teamId, String(pi!.id), [
    'mexerica-new:openai-chat',
    ai.baseUrl,
    'e2e-skill-trial-key',
    'first',
  ])
  await until('the model of the key', async () => {
    const models = await keyModels(as, stack.teamId, String(pi!.id))

    return models.length > 0
  })
  ai.requests.length = 0

  return ai
}

export async function tryTheSkill(
  { app, server, step }: AreaContext,
  {
    ai,
    press,
  }: { ai: Awaited<ReturnType<typeof startKeyAi>>; press: (name: string) => Promise<void> },
) {
  const { page } = app
  const dialog = page.getByRole('dialog')
  const answer = (text: string) => dialog.getByRole('region').filter({ hasText: text })
  const before = ai.requests.length
  const asked = () => ai.requests.slice(before)
  const saved = (change: string) =>
    mongo(
      server.stack,
      `await db.collection('mexerica_skill_trials').updateOne({ name: args }, ${change})`,
      SKILL,
    )
  const openTrial = async () => {
    await page.getByText(SKILL, { exact: true }).first().click()
    await page.getByText('Does it really help?').waitFor()
  }
  const markAll = async (see: () => Promise<unknown> = () => Promise.resolve()) => {
    for (const request of REQUESTS) {
      await dialog.getByText(request).waitFor()
      await see()
      for (const [text, mark] of [
        [HELPED, 'Right'],
        [PLAIN, 'Wrong'],
      ] as const) {
        const button = answer(text).getByRole('button', { name: mark, exact: true })

        await button.click()
        await until('the mark to be kept', async () => {
          // After the last mark only the chosen one is left, and it no longer changes.
          return (await button.getAttribute('aria-pressed')) === 'true'
        })
      }
      await press(request === REQUESTS.at(-1) ? 'See the result' : 'Next')
    }
    await dialog.waitFor({ state: 'hidden' })
  }

  await step('Open a skill and write three requests: nothing is sent', async () => {
    await openTrial()
    await page.getByRole('button', { name: /^Test (the skill|again)$/u }).click()
    await dialog.getByText('Nothing was sent yet.').waitFor()
    await dialog.getByText(/^Pi · /u).waitFor()
    for (const [index, request] of REQUESTS.entries())
      await dialog.getByRole('textbox', { name: `Request ${String(index + 1)}` }).fill(request)
    await page.waitForTimeout(3000)
    must(asked().length === 0, 'nothing to reach the AI before the button')
  })
  await step('Give up: still nothing is sent', async () => {
    await press('Not now')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForTimeout(3000)
    must(asked().length === 0, 'nothing to reach the AI')
  })
  await step('Test: six answers, three with the skill, and no tools', async () => {
    await page.getByRole('button', { name: /^Test (the skill|again)$/u }).click()
    for (const [index, request] of REQUESTS.entries())
      await dialog.getByRole('textbox', { name: `Request ${String(index + 1)}` }).fill(request)
    await press('Test')
    await dialog.getByText('Request 1 of 3').waitFor({ timeout: 180_000 })
    const got = asked()

    must(got.length === 6, `six questions, got ${String(got.length)}`)
    must(got.filter(({ text }) => text.includes(INSIDE)).length === 3, 'three with the skill')
    must(
      got.every(({ tools }) => tools.length === 0),
      'no tools in any of them',
    )
    console.log(
      `  sent in all: ${String(got.reduce((sum, { text }) => sum + text.length, 0))} characters`,
    )
  })
  await step('Mark the answers: which one used the skill stays hidden until the end', async () => {
    await markAll(async () => {
      if (await dialog.getByText('Request 3 of 3').isVisible()) return
      must((await dialog.getByText('With the skill').count()) === 0, 'the sides to be hidden')
      await dialog.getByText('Answer A').waitFor()
    })
  })
  await step('The result, and that the use could not be measured', async () => {
    await page.getByText('With the skill: 3 of 3 right').waitFor()
    await page.getByText('Without it: 0 of 3').waitFor()
    await page
      .getByText('It was not possible to measure how much this test used.')
      .scrollIntoViewIfNeeded()
  })
  await step('See the answers again, now with the sides', async () => {
    await page.getByRole('button', { name: 'See answers' }).click()
    await dialog.getByRole('region', { name: 'With the skill' }).getByText(HELPED).waitFor()
    await dialog.getByRole('region', { name: 'Without the skill' }).getByText(PLAIN).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  })
  let release: () => void = () => {}

  await step('Test again and stop it', async () => {
    ai.script.hold = new Promise<void>((done) => {
      release = done
    })
    await page.getByRole('button', { name: 'Test again' }).click()
    await press('Test')
    await dialog.getByText('0 of 6 answers ready').waitFor()
    await press('Stop')
    await dialog.getByText('The test stopped').waitFor()
  })
  await step('Continue, and mark them all', async () => {
    release()
    ai.script.hold = undefined
    await press('Continue')
    await dialog.getByText('Request 1 of 3').waitFor({ timeout: 180_000 })
    // The simulated AI has no plan. From here on the test is as one of an AI that has it: the use
    // is missing until the next reading, which leaves `spent` here.
    saved('{ $unset: { spent: 1 } }')
    await markAll()
    await page.getByText('With the skill: 3 of 3 right').waitFor()
    await page.getByText(/^Waiting for .+ to say how much was used/u).scrollIntoViewIfNeeded()
  })
  await step('The reading comes: the open result shows how much the limit moved', async () => {
    saved(`{ $set: { spent: [{ id: 'five_hour', label: '5h', from: 12, to: 14 }] } }`)
    await page
      .getByText('from 12% to 14% of the limit.')
      .scrollIntoViewIfNeeded({ timeout: 60_000 })
  })
  await page.getByRole('button', { name: 'Personal', exact: true }).click()
  await page.getByRole('button', { name: 'Team', exact: true }).click()
}
