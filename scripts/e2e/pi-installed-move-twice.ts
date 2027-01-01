// Mexerica: where an exact text stands on the screen, and what is kept the instant the chat shows it
// twice. The lists around the chat repeat what it says (last message, open questions): only the
// chat's own posts, records and cards are counted.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { shot } from './pi-installed-app.ts'
import { artifacts } from './processes.ts'

import type { Locator, Page } from 'playwright-core'

let server: () => Promise<unknown> = async () => null

/** How to ask the server for the conversation it has. */
export const listWith = (read: () => Promise<unknown>) => {
  server = read
}

const places = (found: Locator) =>
  found.evaluateAll((elements) =>
    elements.map((element) => {
      const inside = (selector: string) => element.closest(selector)
      const post = inside('[data-post-id], [data-message-id]')
      const record = post ?? inside('[data-decision-record], [data-decision-question]')

      return {
        where: inside('[data-sidebar-row]') ? 'list' : record ? 'chat' : 'elsewhere',
        id: post?.getAttribute('data-post-id') ?? post?.getAttribute('data-message-id') ?? null,
        html: (record ?? element.parentElement!).outerHTML.slice(0, 4000),
      }
    }),
  )

/** The screen, the HTML with its ids and the server's list, written at once. */
export async function keepRepeat(page: Page, name: string, found: unknown) {
  await shot(page, `repeated-${name}`)
  const list = await server().catch(String)

  writeFileSync(
    join(artifacts, `repeated-${name}.json`),
    JSON.stringify({ found, server: list }, null, 1),
  )
}

async function look(page: Page, text: string) {
  const all = await places(page.getByText(text, { exact: true }))
  const chat = all.filter((place) => place.where === 'chat')

  return { all, times: chat.length }
}

/** How often each text stands in the chat, as "1,1"; more than once is written down first. */
export async function inChat(page: Page, texts: string[]) {
  const times: number[] = []

  for (const text of texts) {
    const seen = await look(page, text)

    if (seen.times > 1) await keepRepeat(page, text, seen.all)
    times.push(seen.times)
  }

  return times.join()
}

/** Reads the screen several times a second until stopped, at least 3 s: where each text stood. */
export function watch(page: Page, texts: string[], note: (line: string) => void) {
  const start = Date.now()
  const stood = new Map<string, number>()
  const reader = { on: true }
  let twice = ''
  const reading = (async () => {
    while (reader.on || Date.now() - start < 3000) {
      for (const text of texts) {
        const seen = await look(page, text)

        for (const { where, id } of seen.all) {
          const key = `${text} in the ${where}, id ${String(id)}`

          if (!stood.has(key)) stood.set(key, Date.now() - start)
        }
        if (seen.times > 1 && !twice) {
          twice = `${text} ${String(seen.times)} times in the chat`
          await keepRepeat(page, text, seen.all)
        }
      }
      await sleep(200)
    }
  })()

  return async () => {
    reader.on = false
    await reading
    for (const [key, ms] of stood) note(`seen: ${key}, first after ${String(ms)} ms`)
    if (twice) throw new Error(twice)
  }
}
