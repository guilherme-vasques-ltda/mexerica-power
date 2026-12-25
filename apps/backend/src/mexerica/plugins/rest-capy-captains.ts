// The person's own conversation with a Capy captain of the linked project (MEP-625): its captains,
// a page of messages either way, a text sent without interrupting, and a stop. Text only.
import { createHash } from 'node:crypto'

import { z } from 'zod'

import { Rejected } from './adapter'
import { block, line } from './redact'
import { id, parse, validate } from './rest-shared'

import type { Adapter, Captain, ChatMessage, ChatPage, Target } from './adapter'
import type { ApiRequest } from './rest-shared'

const PAGE = 100
const WALK = 10
const OWN = 60_000

export const owned = z.string().max(2000)

export const chatCursor = z.string().regex(/^[0-9A-Za-z_-]{13,26}$/u)
/**
 * Past every event id the service hands out: paging back from it opens a conversation at its end.
 * The service pages from the oldest without a cursor; a conversation of hundreds of pages would
 * otherwise never reach its newest messages.
 */
export const CAPY_END = '7ZZZZZZZZZZZZZZZZZZZZZZZZZ'
const EVENT = /^[0-9A-HJKMNP-TV-Z]{26}$/u

/** Where to read newer messages from: the service's cursor, else the last event seen. */
export const nextCursor = (page: { cursor: string | null; items: { id: string }[] }) =>
  page.cursor ?? page.items.findLast((item) => EVENT.test(item.id))?.id ?? null
const captain = z.object({
  id,
  projectId: id.nullable(),
  name: owned,
  status: z.enum(['working', 'waiting', 'idle', 'failed', 'archived']),
  archived: z.boolean(),
  // The service sends null for what is not set; any optional field takes null as absent.
  needsYou: z.boolean().nullish(),
  avatar: z
    .object({ kind: z.string().max(20).nullish(), value: z.string().max(200).nullish() })
    .nullish(),
  ask: z.object({ kind: z.string().max(40).nullish(), text: owned.nullish() }).nullish(),
})
const transcript = z.object({
  items: z
    .array(
      z.object({
        id: z.string().max(64),
        source: z.enum(['user', 'assistant', 'tool']),
        text: z.string().max(200_000).nullish(),
        authorName: owned.nullish(),
        createdAt: z.string().max(64).nullish(),
      }),
    )
    .max(200),
  cursor: chatCursor.nullable(),
  beforeCursor: chatCursor.nullish(),
})
const receipt = z.object({ id: z.string().max(64), deduped: z.boolean().nullish() })

type Raw = z.infer<typeof captain>
type Transcript = z.infer<typeof transcript>

export const date = (value?: string | null) =>
  value && !Number.isNaN(Date.parse(value)) ? value : null
const face = (raw: Raw) =>
  raw.avatar?.kind === 'emoji' && raw.avatar.value && raw.avatar.value.length <= 16
    ? raw.avatar.value
    : undefined

function shown(raw: Raw, token: string): Captain {
  const ask =
    raw.ask?.kind === 'conversation' && raw.ask.text ? block(raw.ask.text, token, 2000) : ''

  return {
    id: raw.id,
    name: line(raw.name, token, 60) || 'Capy',
    ...(face(raw) ? { face: face(raw) } : {}),
    status: raw.status === 'archived' ? 'idle' : raw.status,
    needsYou: raw.needsYou === true,
    ...(ask ? { ask } : {}),
  }
}

/** People and the captain only: tool lines, agents' notes and empty rows stay out. */
function messages(page: Transcript, token: string): ChatMessage[] {
  return page.items.flatMap((item): ChatMessage[] => {
    if (item.source === 'tool') return []
    const text = block(item.text ?? '', token, 8000)

    if (!text) return []

    return [
      {
        id: item.id,
        from: item.source === 'assistant' ? 'captain' : 'person',
        ...(item.source === 'user' && item.authorName
          ? { author: line(item.authorName, token, 60) }
          : {}),
        text,
        at: date(item.createdAt),
      },
    ]
  })
}

export function capyCaptains(
  request: ApiRequest,
): Required<Pick<Adapter, 'captains' | 'captainMessages' | 'captainSend' | 'captainStop'>> {
  // A captain once found in the project is trusted for a minute per key, not asked on every page.
  const checked = new Map<string, number>()

  /** A captain of exactly this project, or nothing at all. */
  async function own(target: Target, token: string, captainId: string, spend: () => void) {
    validate(target, 'capy')
    if (!id.safeParse(captainId).success) throw new Error('Destino divergente.')
    const key = JSON.stringify([
      createHash('sha256').update(token).digest('hex'),
      target.project,
      captainId,
    ])
    const at = checked.get(key)

    if (at && Date.now() - at < OWN) return
    spend()
    const raw = parse(
      captain,
      await request('capy', token, `/captains/${encodeURIComponent(captainId)}`),
    )

    if (raw.id !== captainId || raw.projectId !== target.project || raw.archived)
      throw new Error('Destino divergente.')
    if (checked.size >= 500) checked.delete(checked.keys().next().value!)
    checked.set(key, Date.now())
  }
  const page = async (token: string, captainId: string, query: string, spend: () => void) => {
    spend()

    return parse(
      transcript,
      await request(
        'capy',
        token,
        `/threads/${encodeURIComponent(captainId)}/messages?limit=${String(PAGE)}${query}`,
      ),
    )
  }

  return {
    async captains(target, token) {
      validate(target, 'capy')
      const list = parse(
        z.object({ items: z.array(z.unknown()).max(100) }),
        await request('capy', token, '/captains?limit=100'),
      )

      return list.items.flatMap((item) => {
        const parsed = captain.safeParse(item)

        return parsed.success && parsed.data.projectId === target.project && !parsed.data.archived
          ? [shown(parsed.data, token)]
          : []
      })
    },
    async captainMessages(target, token, captainId, at = {}): Promise<ChatPage> {
      const spend = at.spend ?? (() => {})

      await own(target, token, captainId, spend)
      if (at.before) {
        const older = await page(token, captainId, `&before=${at.before}`, spend)

        return { messages: messages(older, token), older: older.beforeCursor ?? null, newer: null }
      }
      if (at.after) {
        const newer = await page(token, captainId, `&after=${at.after}`, spend)

        return {
          messages: messages(newer, token),
          older: null,
          newer: nextCursor(newer) ?? at.after,
        }
      }
      // Opened at its end: one page back from past the newest event, older ones on demand.
      try {
        const end = await page(token, captainId, `&before=${CAPY_END}`, spend)

        return {
          messages: messages(end, token),
          older: end.beforeCursor ?? null,
          newer: nextCursor(end),
        }
      } catch (error) {
        // A service that refuses that cursor still opens the conversation, walking from the start.
        if (!(error instanceof Rejected) || error.status !== 400) throw error
      }
      let current = await page(token, captainId, '', spend)
      let last = current
      let from: string | undefined

      // With no cursor a page may start at the oldest: walk toward the newest, within a bound,
      // showing the last page that had anything. A service that always hands a cursor back ends
      // the walk on its first empty page instead of showing an empty conversation.
      if (!current.beforeCursor && current.cursor) {
        for (let step = 0; step < WALK && current.cursor && current.cursor !== from; step++) {
          from = current.cursor
          current = await page(token, captainId, `&after=${from}`, spend)
          if (current.items.length === 0) break
          last = current
        }
      }
      const partial = Boolean(
        from && current.items.length > 0 && current.cursor && current.cursor !== from,
      )

      return {
        messages: messages(last, token),
        older: last.beforeCursor ?? null,
        newer: current.cursor ?? from ?? null,
        ...(partial ? { partial: true as const } : {}),
      }
    },
    async captainSend(target, token, captainId, text, clientKey) {
      await own(target, token, captainId, () => {})
      const sent = parse(
        receipt,
        await request('capy', token, `/threads/${encodeURIComponent(captainId)}/message`, 'POST', {
          text,
          clientKey,
          delivery: 'steer',
        }),
      )

      return { deduped: sent.deduped === true }
    },
    async captainStop(target, token, captainId) {
      await own(target, token, captainId, () => {})
      await request('capy', token, `/threads/${encodeURIComponent(captainId)}/interrupt`, 'POST')
    },
  }
}
