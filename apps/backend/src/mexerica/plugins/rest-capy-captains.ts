// The person's own conversation with a Capy captain of the linked project (MEP-625): its captains,
// a page of messages either way, a text sent without interrupting, and a stop. Text only.
import { z } from 'zod'

import { block, line } from './redact'
import { id, parse, validate } from './rest-shared'

import type { Adapter, Captain, ChatMessage, ChatPage, Target } from './adapter'
import type { ApiRequest } from './rest-shared'

const PAGE = 100
const WALK = 10
const owned = z.string().max(2000)

export const chatCursor = z.string().regex(/^[0-9A-Za-z_-]{13,26}$/u)
const captain = z.object({
  id,
  projectId: id.nullable(),
  name: owned,
  status: z.enum(['working', 'waiting', 'idle', 'failed', 'archived']),
  archived: z.boolean(),
  needsYou: z.boolean().optional(),
  avatar: z
    .object({ kind: z.string().max(20), value: z.string().max(200) })
    .partial()
    .optional(),
  ask: z
    .object({ kind: z.string().max(40), text: owned.nullable() })
    .partial()
    .optional(),
})
const transcript = z.object({
  items: z
    .array(
      z.object({
        id: z.string().max(64),
        source: z.enum(['user', 'assistant', 'tool']),
        text: z.string().max(200_000),
        authorName: owned.optional(),
        createdAt: z.string().max(64).optional(),
      }),
    )
    .max(200),
  cursor: chatCursor.nullable(),
  beforeCursor: chatCursor.nullable().optional(),
})
const receipt = z.object({ id: z.string().max(64), deduped: z.boolean().optional() })

type Raw = z.infer<typeof captain>
type Transcript = z.infer<typeof transcript>

const date = (value?: string) => (value && !Number.isNaN(Date.parse(value)) ? value : null)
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
    const text = block(item.text, token, 8000)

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
  /** A captain of exactly this project, or nothing at all. */
  async function own(target: Target, token: string, captainId: string) {
    validate(target, 'capy')
    if (!id.safeParse(captainId).success) throw new Error('Destino divergente.')
    const raw = parse(
      captain,
      await request('capy', token, `/captains/${encodeURIComponent(captainId)}`),
    )

    if (raw.id !== captainId || raw.projectId !== target.project || raw.archived)
      throw new Error('Destino divergente.')
  }
  const page = async (token: string, captainId: string, query: string) =>
    parse(
      transcript,
      await request(
        'capy',
        token,
        `/threads/${encodeURIComponent(captainId)}/messages?limit=${String(PAGE)}${query}`,
      ),
    )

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
      await own(target, token, captainId)
      if (at.before) {
        const older = await page(token, captainId, `&before=${at.before}`)

        return { messages: messages(older, token), older: older.beforeCursor ?? null, newer: null }
      }
      if (at.after) {
        const newer = await page(token, captainId, `&after=${at.after}`)

        return { messages: messages(newer, token), older: null, newer: newer.cursor ?? at.after }
      }
      let from: string | undefined
      let current = await page(token, captainId, '')

      // With no cursor a page may start at the oldest: walk to the newest, within a bound.
      if (!current.beforeCursor && current.cursor) {
        for (let step = 0; step < WALK && current.cursor && current.cursor !== from; step++) {
          from = current.cursor
          current = await page(token, captainId, `&after=${from}`)
        }
      }
      const partial = Boolean(from && current.cursor && current.cursor !== from)

      return {
        messages: messages(current, token),
        older: current.beforeCursor ?? null,
        newer: current.cursor ?? from ?? null,
        ...(partial ? { partial: true as const } : {}),
      }
    },
    async captainSend(target, token, captainId, text, clientKey) {
      await own(target, token, captainId)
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
      await own(target, token, captainId)
      await request('capy', token, `/threads/${encodeURIComponent(captainId)}/interrupt`, 'POST')
    },
  }
}
