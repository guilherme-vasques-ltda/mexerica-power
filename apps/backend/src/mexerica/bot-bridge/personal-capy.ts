import { z } from 'zod'

import { db, mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { block, line } from '../plugins/redact'

import { AgentApiError, readCapy } from './agent-clients'
import { personalCapyAccount } from './agents'
import { member } from './store'

import type { Scope } from './store'
import type { ClientSession } from 'mongodb'

export const capyId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)
export const capyRevision = z.string().regex(/^[a-f0-9]{64}$/u)
export const capyEvent = z.string().regex(/^[\w-]{13,26}$/u)
export const capyCursor = z.string().regex(/^\d{1,15}:[A-Za-z0-9_-]{1,100}$/u)

const status = z.enum(['working', 'waiting', 'idle', 'failed', 'archived'])
const thread = z.object({
  id: capyId,
  projectId: capyId.nullable(),
  status,
  archived: z.boolean(),
  visibility: z.enum(['org', 'private']).optional(),
})
const captain = thread.extend({ name: z.string(), description: z.string().nullish() })
const message = z.object({
  id: z.string().max(100),
  source: z.string(),
  sender: z.unknown().optional(),
  text: z.string(),
  authorName: z.string().nullish(),
})

const lost = () => new AppError(409, 'agent_unauthorized', 'Acesso ao Capy indisponível.')

export type PersonalCapyOp =
  | { kind: 'capy-captains'; revision?: string; cursor?: string; pinned?: string[] }
  | { kind: 'capy-history'; revision: string; captain: string; after?: string }

type Connection = { revision: string; open: () => string }

export async function supportsPersonalCapy() {
  const reply: unknown = await db().command({ hello: 1 })
  const parsed = z
    .object({
      maxWireVersion: z.number(),
      setName: z.string().optional(),
      msg: z.string().optional(),
    })
    .safeParse(reply)

  return (
    parsed.success &&
    parsed.data.maxWireVersion >= 13 &&
    (Boolean(parsed.data.setName) || parsed.data.msg === 'isdbgrid')
  )
}

export function personalCapy(
  scope: Scope,
  op: PersonalCapyOp,
  checkSession: (session: ClientSession) => Promise<void>,
) {
  return readPersonalCapy(op, () =>
    mongo.withSession({ snapshot: true }, async (session) => {
      await checkSession(session)
      await member(scope, session, false)

      return personalCapyAccount(scope, session)
    }),
  )
}

export async function readPersonalCapy(
  op: PersonalCapyOp,
  authorize: () => Promise<Connection | null>,
  get = readCapy,
) {
  const account = await authorize()

  if (!account) {
    if (op.kind === 'capy-captains' && !op.revision) return { connected: false as const }
    throw lost()
  }

  if (op.revision !== undefined && op.revision !== account.revision) throw lost()
  if (op.kind === 'capy-captains' && op.pinned?.length && !op.revision) throw lost()
  const data = await capyRead(op, account.open(), get).catch((error: unknown) => {
    if (error instanceof AgentApiError && (error.kind === 'unauthorized' || error.status === 404))
      throw lost()
    throw error
  })

  if ((await authorize())?.revision !== account.revision) throw lost()

  return op.kind === 'capy-captains'
    ? { ...data, connected: true as const, revision: account.revision }
    : data
}

export async function capyRead(op: PersonalCapyOp, key: string, get = readCapy) {
  const secret = /\bcapy_[A-Za-z0-9_-]{43}\b/gu
  const filterText = (value: string) => value.replace(secret, '[segredo removido]')
  const display = (value: string, limit: number) => line(filterText(value), key, limit)
  const opaque = (value: string) => {
    if (value.includes(key) || filterText(value) !== value) throw new Error('Resposta inválida.')

    return value
  }
  const show = (raw: z.infer<typeof captain>) => ({
    id: opaque(raw.id),
    name: display(raw.name, 80),
    description: display(raw.description ?? '', 140),
    status: raw.status,
    history: raw.visibility === 'org',
  })
  const live = (raw: z.infer<typeof thread>) => !raw.archived && raw.status !== 'archived'

  if (op.kind === 'capy-captains') {
    const query = new URLSearchParams({ limit: '100' })

    if (op.cursor) query.set('cursor', op.cursor)
    const chosen = await Promise.all(
      [...new Set(op.pinned ?? [])].map(async (id) => {
        try {
          const row = captain.parse(await get(`/captains/${encodeURIComponent(id)}`, key))

          if (row.id !== id) throw lost()

          return live(row) ? [show(row)] : []
        } catch (error) {
          if (error instanceof AgentApiError && error.status === 404) return []
          throw error
        }
      }),
    )
    const page = z
      .object({ items: z.array(captain).max(100), cursor: capyCursor.nullable() })
      .parse(await get(`/captains?${query.toString()}`, key))

    return {
      items: page.items.filter(live).map(show),
      chosen: chosen.flat(),
      cursor: page.cursor && opaque(page.cursor),
    }
  }

  const id = encodeURIComponent(op.captain)
  const path = `/threads/${id}` as const
  const requireTarget = async () => {
    const current = thread.parse(await get(path, key))
    const root = captain.parse(await get(`/captains/${id}`, key))

    if (
      current.id !== op.captain ||
      root.id !== current.id ||
      current.projectId !== root.projectId ||
      current.visibility !== 'org' ||
      root.visibility !== 'org' ||
      !live(root) ||
      !live(current)
    )
      throw lost()

    return root
  }
  const query = new URLSearchParams({ limit: '40' })

  if (op.after) query.set('after', op.after)
  const first = await requireTarget()
  const page = z
    .object({ items: z.array(message).max(200), cursor: capyEvent.nullable() })
    .parse(await get(`${path}/messages?${query.toString()}`, key))
  const last = await requireTarget()

  if (first.projectId !== last.projectId) throw lost()
  const seen = new Set<string>()

  return {
    captain: show(last),
    cursor: page.cursor && opaque(page.cursor),
    items: page.items.flatMap((item) => {
      if (
        (item.source !== 'user' && item.source !== 'assistant') ||
        item.sender != null ||
        seen.has(item.id)
      )
        return []
      const text = block(filterText(item.text), key, 8000)

      if (!text) return []
      seen.add(item.id)

      return [
        {
          id: opaque(item.id),
          source: item.source,
          text,
          author: display(item.authorName ?? '', 80),
        },
      ]
    }),
  }
}
