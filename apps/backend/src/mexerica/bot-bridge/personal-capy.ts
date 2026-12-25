import { z } from 'zod'

import { db, mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { stripInvisibleChars } from '../invisible-chars'
import { redact, REMOVED } from '../plugins/redact'
import { CAPY_END } from '../plugins/rest-capy-captains'

import { AgentApiError, readCapy, sendCapy } from './agent-clients'
import { personalCapyAccount } from './agents'
import {
  thread,
  captain,
  captainFace,
  crewThread,
  child,
  message,
  capyCursor,
  capyEvent,
  capySubagentCursor,
} from './personal-capy-schema'
import { member } from './store'

import type { operation } from './operations'
import type { Scope } from './store'
import type { ClientSession } from 'mongodb'

const lost = () => new AppError(409, 'agent_unauthorized', 'Acesso ao Capy indisponível.')

type PersonalCapyOp = Extract<z.infer<typeof operation>, { kind: `capy-${string}` }>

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
  send = sendCapy,
) {
  const account = await authorize()

  if (!account) {
    if (op.kind === 'capy-captains' && !op.revision) return { connected: false as const }
    throw lost()
  }

  if (op.revision !== undefined && op.revision !== account.revision) throw lost()
  if (op.kind === 'capy-captains' && op.pinned?.length && !op.revision) throw lost()
  const reauthorize = async () => {
    if ((await authorize())?.revision !== account.revision) throw lost()
  }
  const data = await capyRead(op, account.open(), get, send, reauthorize).catch(
    (error: unknown) => {
      if (error instanceof AgentApiError && (error.kind === 'unauthorized' || error.status === 404))
        throw lost()
      throw error
    },
  )

  await reauthorize()

  return op.kind === 'capy-captains'
    ? { ...data, connected: true as const, revision: account.revision }
    : data
}

async function capyRead(
  op: PersonalCapyOp,
  key: string,
  get: typeof readCapy,
  send: typeof sendCapy,
  reauthorize: () => Promise<void>,
) {
  const secret = /capy_[A-Za-z0-9_-]{43,}/gu
  const filterText = (value: string) => redact(value, key).replace(secret, REMOVED)
  const display = (value: string, limit: number) =>
    filterText(value).replace(/\s+/gu, ' ').trim().slice(0, limit)
  const opaque = (value: string) => {
    if (value.includes(key) || value.replace(secret, REMOVED) !== value) throw lost()

    return value
  }
  const show = (raw: z.infer<typeof captain>) => ({
    id: opaque(raw.id),
    name: display(raw.name, 80),
    description: display(raw.description ?? '', 140),
    status: raw.status,
    projectId: raw.projectId === null ? null : opaque(raw.projectId),
    ...captainFace(raw.avatar),
  })
  const live = (raw: z.infer<typeof thread>) => !raw.archived && raw.status !== 'archived'

  if (op.kind === 'capy-captains') {
    const query = new URLSearchParams({ limit: '100' })

    if (op.cursor) query.set('cursor', opaque(op.cursor))
    const page = z
      .object({ items: z.array(captain).max(100), cursor: capyCursor.nullable() })
      .parse(await get(`/captains?${query.toString()}`, key))
    const chosen = await Promise.all(
      [...new Set(op.pinned ?? [])].map(async (id) => {
        try {
          const row = captain.parse(await get(`/captains/${opaque(id)}`, key))

          if (row.id !== id) throw lost()

          return live(row) ? [show(row)] : []
        } catch (error) {
          if (error instanceof AgentApiError && error.status === 404) return []
          throw error
        }
      }),
    )

    return {
      items: page.items.filter(live).map(show),
      chosen: chosen.flat(),
      cursor: page.cursor && opaque(page.cursor),
    }
  }

  const id = opaque(op.captain)
  const path = `/threads/${id}` as const
  const requireTarget = async () => {
    const current = thread.parse(await get(path, key))
    const root = captain.parse(await get(`/captains/${id}`, key))

    if (
      current.id !== op.captain ||
      root.id !== current.id ||
      current.projectId !== op.projectId ||
      root.projectId !== op.projectId ||
      !live(root) ||
      !live(current)
    )
      throw lost()

    return root
  }

  if (op.kind === 'capy-send') {
    const text = stripInvisibleChars(op.text)

    if (text.includes(key) || text.replace(secret, REMOVED) !== text)
      throw new AppError(400, 'bridge_invalid', 'Entrada inválida.')
    const clientKey = opaque(op.clientKey)

    await requireTarget()
    await reauthorize()
    const receipt = z
      .object({ id: capyEvent, deduped: z.boolean() })
      .parse(await send(`${path}/message`, key, op.text, clientKey))

    await requireTarget()

    return { id: opaque(receipt.id), deduped: receipt.deduped }
  }
  await requireTarget()
  if (op.kind === 'capy-history') {
    const query = new URLSearchParams({ limit: '40' })

    if (op.after) query.set('after', opaque(op.after))
    else query.set('before', opaque(op.before ?? CAPY_END))
    const transcript = z.object({
      items: z.array(message).max(200),
      cursor: capyEvent.nullable(),
      beforeCursor: capyEvent.nullable(),
    })
    const read = async () => transcript.parse(await get(`${path}/messages?${query}`, key))
    const page = await read().catch(async (error: unknown) => {
      if (op.before || op.after || !(error instanceof AgentApiError) || error.status !== 400)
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
    const last = await requireTarget()
    const seen = new Set<string>()

    return {
      captain: show(last),
      cursor: page.cursor && opaque(page.cursor),
      beforeCursor: page.beforeCursor && opaque(page.beforeCursor),
      items: page.items.flatMap((item) => {
        if (
          (item.source !== 'user' && item.source !== 'assistant') ||
          item.sender != null ||
          seen.has(item.id)
        )
          return []
        const text = filterText(item.text).trim().slice(0, 8000)

        if (!text) return []
        seen.add(item.id)

        return [{ id: opaque(item.id), source: item.source, text }]
      }),
    }
  }
  const matchesCrew = (front: z.infer<typeof crewThread>) =>
    front.id !== id &&
    front.projectId === op.projectId &&
    (!front.captain || front.captain.jamId === id) &&
    live(front)
  const crew = async () =>
    z
      .object({ items: z.array(crewThread) })
      .parse(await get(`/captains/${id}/crew`, key))
      .items.filter(matchesCrew)

  if (op.kind === 'capy-crew') {
    const items = await crew()

    await requireTarget()

    return {
      more: items.length > 100,
      items: items.slice(0, 100).map((front) => ({
        id: opaque(front.id),
        title: display(front.title ?? '', 100),
        status: front.status,
      })),
    }
  }
  const frontId = opaque(op.thread)
  const requireFront = async () => {
    if (!(await crew()).some((front) => front.id === frontId)) throw lost()
    const current = crewThread.parse(await get(`/threads/${frontId}`, key))

    if (current.id !== frontId || !matchesCrew(current) || current.captain?.jamId !== id)
      throw lost()
  }

  await requireFront()
  const query = new URLSearchParams({ limit: '50' })

  if (op.after) query.set('after', opaque(op.after))
  const page = z
    .object({ items: z.array(child).max(200), cursor: capySubagentCursor.nullable() })
    .parse(await get(`/threads/${frontId}/subagents?${query}`, key))

  if (page.items.some((item) => item.threadId !== frontId || item.projectId !== op.projectId))
    throw lost()
  await requireFront()
  await requireTarget()

  return {
    cursor: page.cursor && opaque(page.cursor),
    items: page.items
      .filter((item) => !item.archived)
      .map((item) => ({
        id: opaque(item.id),
        path: opaque(item.subagentPath),
        title: display(item.title ?? '', 100),
        status: item.status,
      })),
  }
}
