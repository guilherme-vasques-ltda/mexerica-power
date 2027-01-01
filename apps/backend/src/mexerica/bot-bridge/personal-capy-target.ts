// Reading the conversation of one Captain: the Captain still reachable, and its messages.
import { z } from 'zod'

import { CAPY_END } from '../plugins/rest-capy-captains'

import { AgentApiError } from './agent-clients'
import { captain, capyEvent, message, thread } from './personal-capy-schema'
import { captainGone, capyLost } from './personal-capy-view'

import type { readCapy } from './agent-clients'
import type { capyView } from './personal-capy-view'

type View = ReturnType<typeof capyView>
type Page = { before?: string; after?: string }

/** Pages a message is looked for in, from the page the app was showing. */
const FIND_PAGES = 4

export async function requireCapyTarget(
  op: { captain: string; projectId: string | null },
  key: string,
  get: typeof readCapy,
  { opaque, live }: View,
) {
  const id = opaque(op.captain)
  const front = (async () => thread.parse(await get(`/threads/${id}`, key).catch(captainGone)))()
  const owner = (async () => captain.parse(await get(`/captains/${id}`, key).catch(captainGone)))()

  // Read together, judged in order: the thread first, without waiting for a slow Captain.
  owner.catch(() => {})
  const current = await front
  const root = await owner

  if (
    current.id !== op.captain ||
    root.id !== current.id ||
    current.projectId !== op.projectId ||
    root.projectId !== op.projectId ||
    !live(root) ||
    !live(current)
  )
    throw capyLost('captain_gone')

  return root
}

const transcript = z.object({
  items: z.array(message).max(200),
  cursor: capyEvent.nullable(),
  beforeCursor: capyEvent.nullable(),
})

export async function capyPage(
  path: `/threads/${string}`,
  page: Page,
  key: string,
  get: typeof readCapy,
  { opaque }: View,
) {
  const query = new URLSearchParams({ limit: '40' })

  if (page.after) query.set('after', opaque(page.after))
  else query.set('before', opaque(page.before ?? CAPY_END))
  const read = async () => transcript.parse(await get(`${path}/messages?${query}`, key))

  return read().catch(async (error: unknown) => {
    if (page.before || page.after || !(error instanceof AgentApiError) || error.status !== 400)
      throw error
    query.delete('before')
    let fallback = await read()

    for (let i = 0; i < 4 && fallback.cursor; i++) {
      if (fallback.cursor === query.get('after')) break
      query.set('after', opaque(fallback.cursor))
      fallback = await read()
    }

    return fallback
  })
}

/**
 * One of the Captain's answers, read again from the page the app had it on. New messages push the
 * latest page on, so older pages are read too (newer ones after an `after` page), a few at most.
 */
export async function findCapyMessage(
  path: `/threads/${string}`,
  page: Page,
  id: string,
  key: string,
  get: typeof readCapy,
  view: View,
) {
  let from = page

  for (let i = 0; i < FIND_PAGES; i++) {
    const current = await capyPage(path, from, key, get, view)
    const found = current.items.find(
      (item) => item.id === id && item.source === 'assistant' && item.sender == null,
    )

    if (found) return found
    const next = page.after ? current.cursor : current.beforeCursor

    if (!next || next === (from.after ?? from.before)) return undefined
    from = page.after ? { after: next } : { before: next }
  }

  return undefined
}
