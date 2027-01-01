// Mexerica: on the installed app, an Agent on a model only Pi has, once the server turns Pi off: what
// it is sent waits, the screen says why, and it goes once its owner chooses another model there.
import { setTimeout as sleep } from 'node:timers/promises'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { openAgent, post, shot, type } from './pi-installed-app.ts'
import { number } from './pi-installed-move-app.ts'
import { keyModels, signInPi } from './pi-sign-in.ts'
import { agentOn } from './run-pi-common.ts'
import { until } from './wikis-app-open.ts'

import type { client } from './binding-access-scenarios.ts'
import type { Asked } from './pi-installed-move-ai.ts'
import type { Agent, Json } from './run-pi-common.ts'
import type { Page } from 'playwright-core'

const TITLE = 'Night Agent'
const NOTICE = 'This model is not available right now. Choose another one to continue.'

type Held = { title: string; agent: Agent; pi: string }

export async function onlyOnPi(
  stack: Parameters<typeof agentOn>[0],
  as: ReturnType<typeof client>,
  pi: string,
  baseUrl: string,
): Promise<Held> {
  const before = await keyModels(as, stack.teamId, pi)

  await signInPi(as, stack.teamId, pi, [
    'mexerica-new:openai-chat',
    baseUrl,
    'e2e-only-in-pi',
    'first',
  ])
  const model = await until(
    'the model only Pi has',
    async () => (await keyModels(as, stack.teamId, pi)).find((id) => !before.includes(id)),
    3 * 60_000,
  )
  const agent = await agentOn(stack, pi, { title: TITLE })
  const chosen = await as(
    'PATCH',
    `/agent/conversations/${agent.sessionId}/model-config?${agent.team}`,
    { configId: 'model', value: model },
  )

  must(chosen.status === 200, `the model to be chosen, got ${chosen.text}`)

  return { title: TITLE, agent, pi }
}

/** Opens this Agent's chat and waits for its own box: the one of the chat before is still there. */
export async function openHeld(page: Page, { title }: Held) {
  await openAgent(page, title)
  await page.getByText(`Message ${title}`).first().waitFor({ state: 'attached' })
  await sleep(2000)
}

const reply = (page: Page, i: number) => page.getByText(`REPLY-${number(i)}`, { exact: true })

export async function keepWaiting(page: Page, held: Held, i: number, asked: Asked[]) {
  const { agent, pi } = held

  await openHeld(page, held)
  await page.getByText(NOTICE).first().waitFor({ timeout: 60_000 })
  const before = asked.length
  const text = steps(`MSG-${number(i)} `, [post(`REPLY-${number(i)}`), { text: 'ok' }]).replace(
    `"text":"REPLY-${number(i)}"`,
    `"text":"R\\u0045PLY-${number(i)}"`,
  )

  await type(page, text)
  await sleep(45_000)
  await shot(page, 'model-off')
  must(asked.length === before, 'nothing asked of any AI while the message waits')
  must((await reply(page, i).count()) === 0, 'no answer while it waits')
  const now = (await agent.read()) as Json

  must(now.runtimeId === pi, `nothing chosen for the person, got ${String(now.runtimeId)}`)
}

export async function chooseOther(page: Page, { agent }: Held, i: number) {
  await page.getByRole('button', { name: 'Choose another model', exact: true }).click()
  await page
    .getByRole('option', { name: /second/u })
    .first()
    .waitFor({ timeout: 60_000 })
  await shot(page, 'choose-another')
  await page
    .getByRole('option', { name: /second/u })
    .first()
    .click()
  // By the keyboard: notices of other programs on a test computer may lie over the button.
  const apply = page.getByRole('button', { name: 'Apply', exact: true })

  await until('the choice to be ready', () => apply.isEnabled())
  await apply.press('Enter')
  await reply(page, i)
    .first()
    .waitFor({ timeout: 2 * 60_000 })
  await agent.idle()
  await page.getByText(NOTICE).first().waitFor({ state: 'hidden', timeout: 30_000 })
  await shot(page, 'chosen')
}
