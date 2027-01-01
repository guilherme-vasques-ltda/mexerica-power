// Mexerica: what pi-installed-move.ts does on the installed app's screen, and what it reads back there.
import { setTimeout as sleep } from 'node:timers/promises'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { post, shot, type } from './pi-installed-app.ts'
import { until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Agent } from './run-pi-common.ts'
import type { Page } from 'playwright-core'

export const number = (i: number) => String(i).padStart(2, '0')
/** About a thousand characters, so forty messages pass what a move carries. */
const FILLER = 'the quick tangerine goes to the market and back again. '.repeat(18)

// The screen keeps a new key for Pi on a computer that has one, so an Agent of before is made the
// way it was: the key goes to the built-in AI by the app's own channel.
export async function connect(
  page: Page,
  teamId: string,
  baseUrl: string,
  apiKey: string,
  models = ['first', 'second'],
) {
  await until(
    'the built-in AI to take the key',
    () =>
      page.evaluate(
        ({ id, value }) =>
          (window as unknown as { api: Record<string, (...all: unknown[]) => Promise<unknown>> })
            .api.engineConnect!(id, { card: 'other', label: 'Local AI', value }),
        { id: teamId, value: { baseUrl, type: 'openai-chat', models, apiKey } },
      ),
    3 * 60_000,
  )
}

/** Presses Approve once on whatever card is up; says whether there was one. */
async function approve(page: Page) {
  const press = page
    .locator('[data-decision-card]')
    .filter({ visible: true })
    .getByRole('button', { name: 'Approve once', exact: true })
    .first()

  if (!(await press.isVisible())) return false
  // The card ignores a click in its first second.
  await sleep(1200)
  await press.click()
  await press.waitFor({ state: 'hidden' })

  return true
}

// Message number `i` typed in the app, which the AI answers with REPLY-i after `before`. The answer
// is escaped in the message, so that only the Agent's own bubble reads as one.
export async function say(
  page: Page,
  agent: Agent,
  i: number,
  { before = [] as Step[], long = true, usage = undefined as Step['usage'] } = {},
) {
  const reply = `REPLY-${number(i)}`
  const list = [...before, post(reply), { text: 'ok' }].map((step) => ({ ...step, usage }))
  const text = steps(`MSG-${number(i)} ${long ? FILLER : ''}`, list).replace(
    `"text":"${reply}"`,
    `"text":"R\\u0045PLY-${number(i)}"`,
  )
  let cards = 0

  await type(page, text)
  await until(
    `${reply} to show`,
    async () => {
      if (await approve(page)) cards++

      return page.getByText(reply, { exact: true }).first().isVisible()
    },
    2 * 60_000,
  )
  await agent.idle()

  return cards
}

/** A message that makes the Agent on Pi ask the owner, and the card that then waits on screen. */
export async function ask(page: Page, agent: Agent, i: number, question: string) {
  const options = [`YES-${number(i)}`, `NO-${number(i)}`]
  const args = { category: 'preference', label: question, question, body: 'Pick one.', options }
  const tool = 'mcp__nuphos_tools__request_user_decision'

  await type(page, steps(`MSG-${number(i)} ask`, [{ tool, args }, { text: 'ok' }]))
  await until(
    'the question to show',
    async () => {
      // Without full access, Pi asks leave to run the tool that asks the question.
      await approve(page)

      return card(page, question).isVisible()
    },
    2 * 60_000,
  )
  await agent.idle()
  await shot(page, 'question')

  return options[0]!
}

export const card = (page: Page, question: string) =>
  page.locator(`[data-decision-question="${question}"]`).first()

export const cards = (page: Page, question: string) =>
  page.locator(`[data-decision-question="${question}"]`).count()

/** How often the answered question and its answer stand in the chat, as their own words. */
export async function kept(page: Page, question: string, option: string) {
  const count = (text: string) => page.getByText(text, { exact: true }).count()

  const first = [await count(question), await count(option)].join()

  if (first !== '1,1') {
    const where = await page.getByText(option, { exact: true }).evaluateAll((all) =>
      all.map((el) => {
        let up: Element | null = el
        const path: string[] = []

        for (let n = 0; n < 7 && up; n++, up = up.parentElement)
          path.push(
            [up.tagName, ...[...up.attributes].map((at) => `${at.name}=${at.value.slice(0, 40)}`)].join(' '),
          )

        return path.join(' < ')
      }),
    )

    console.log('EXTRA', first, JSON.stringify(where))
    await sleep(5000)
    console.log('EXTRA five seconds later', [await count(question), await count(option)].join())
  }

  return first
}

export const answer = (page: Page, question: string, option: string) =>
  card(page, question)
    .getByRole('button', { name: new RegExp(option, 'u') })
    .first()
    .click()

export const BUSY = 'Finish active jobs, approvals and routines before switching.'

/** The button in the Agent's details, and its confirmation. */
export async function pressMove(page: Page, action: 'Switch to Pi' | 'Go back to the built-in AI') {
  const button = page.getByRole('button', { name: action, exact: true })
  const details = page.getByRole('button', { name: 'Agent details', exact: true }).first()

  if ((await details.getAttribute('aria-expanded')) !== 'true') await details.click()
  await until(`"${action}" to be offered`, async () => button.isEnabled(), 2 * 60_000)
  await button.click()
  await page.getByRole('alertdialog').getByRole('button', { name: action, exact: true }).click()
}

/** Whether the details offer the way that goes with where the Agent now runs. */
export async function offers(page: Page, action: 'Switch to Pi' | 'Go back to the built-in AI') {
  return page
    .getByRole('button', { name: action, exact: true })
    .waitFor({ timeout: 30_000 })
    .then(
      () => true,
      () => false,
    )
}

export async function refused(page: Page) {
  await page.getByText(BUSY).first().waitFor({ timeout: 30_000 })
  await shot(page, 'move-refused')
}

// Every numbered bubble a person finds scrolling the whole chat: which ones, and the most times one
// shows on the same screen.
export async function onScreen(page: Page) {
  const sent = new Map<string, number>()
  const replies = new Map<string, number>()
  const read = () =>
    page.evaluate(() => {
      const box = [...document.querySelectorAll<HTMLElement>('*')]
        .filter(
          (el) =>
            el.scrollHeight > el.clientHeight + 20 &&
            /auto|scroll/u.test(getComputedStyle(el).overflowY) &&
            /(?:MSG|REPLY)-\d\d/u.test(el.innerText),
        )
        .sort((a, b) => b.scrollHeight - a.scrollHeight)[0]

      if (!box) return { text: document.body.innerText, top: 0, height: 0, view: 0 }

      return {
        text: box.innerText,
        top: box.scrollTop,
        height: box.scrollHeight,
        view: box.clientHeight,
      }
    })
  const keep = (map: Map<string, number>, text: string, pattern: RegExp) => {
    const here = new Map<string, number>()

    for (const [, id] of text.matchAll(pattern)) here.set(id!, (here.get(id!) ?? 0) + 1)
    for (const [id, times] of here) map.set(id, Math.max(map.get(id) ?? 0, times))
  }
  const chat = page.getByRole('textbox', { name: 'Message' })
  const box = (await chat.boundingBox())!

  const earlier = page.getByRole('button', { name: 'Load earlier messages', exact: true })

  // The chat opens on its latest posts only; the rest are behind this button.
  if (await earlier.isVisible()) await earlier.click()
  await page.mouse.move(box.x + box.width / 2, box.y - 200)
  await page.mouse.wheel(0, 1_000_000)
  await sleep(800)
  let still = 0

  for (let turns = 0; turns < 400 && still < 4; turns++) {
    const now = await read()

    keep(sent, now.text, /^MSG-(\d\d)\b/gmu)
    keep(replies, now.text, /^REPLY-(\d\d)$/gmu)
    still = now.top === 0 ? still + 1 : 0
    await page.mouse.wheel(0, -Math.max(200, Math.floor(now.view * 0.6)))
    await sleep(now.top === 0 ? 1000 : 250)
  }
  // And back down: where the view started is not always the end of the chat.
  for (let turns = 0, end = 0; turns < 400 && end < 4; turns++) {
    const now = await read()

    keep(sent, now.text, /^MSG-(\d\d)\b/gmu)
    keep(replies, now.text, /^REPLY-(\d\d)$/gmu)
    end = now.top + now.view >= now.height - 2 ? end + 1 : 0
    await page.mouse.wheel(0, Math.max(200, Math.floor(now.view * 0.6)))
    await sleep(end ? 1000 : 250)
  }

  return { sent, replies }
}

export const checkScreen = async (page: Page, sent: number[], replies: number[]) => {
  const seen = await onScreen(page)
  const report = (kind: string, want: number[], got: Map<string, number>) => {
    const missing = want.map(number).filter((id) => !got.has(id))
    const repeated = [...got].filter(([, times]) => times > 1).map(([id]) => id)

    must(
      !missing.length && !repeated.length && got.size === want.length,
      `every ${kind} once on screen: wanted ${String(want.length)}, found ${String(got.size)}, missing [${missing.join()}], repeated [${repeated.join()}]`,
    )
  }

  report('message', sent, seen.sent)
  report('answer', replies, seen.replies)

  return `${String(seen.sent.size)} messages and ${String(seen.replies.size)} answers, each once`
}
