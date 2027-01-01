import { z } from 'zod'

import { db, mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { stripInvisibleChars } from '../invisible-chars'
import { REMOVED } from '../plugins/redact'

import { AgentApiError, readCapy, sendCapy } from './agent-clients'
import { personalCapyAccount } from './agents'
import { messageFiles, sentAt, shownFile } from './personal-capy-files'
import {
  captainPage,
  crewThread,
  child,
  capyEvent,
  capySubagentCursor,
} from './personal-capy-schema'
import { capyPage, requireCapyTarget } from './personal-capy-target'
import { capyFailure, capyLost, capyView } from './personal-capy-view'
import { member } from './store'

import type { operation } from './operations'
import type { Scope } from './store'
import type { ClientSession } from 'mongodb'

type PersonalCapyOp = Exclude<
  Extract<z.infer<typeof operation>, { kind: `capy-${string}` }>,
  { kind: 'capy-tree' | 'capy-sources' | 'capy-link' | 'capy-save-file' }
>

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

/** The live session, membership and connection, read together each time it is asked. */
export const capyAuthority =
  (scope: Scope, checkSession: (session: ClientSession) => Promise<void>) => () =>
    mongo.withSession({ snapshot: true }, async (session) => {
      await checkSession(session)
      await member(scope, session, false)

      return personalCapyAccount(scope, session)
    })

export function personalCapy(
  scope: Scope,
  op: PersonalCapyOp,
  checkSession: (session: ClientSession) => Promise<void>,
) {
  return readPersonalCapy(op, capyAuthority(scope, checkSession))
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
    throw capyLost('connection_changed')
  }

  if (op.revision !== undefined && op.revision !== account.revision)
    throw capyLost('connection_changed')
  if (op.kind === 'capy-captains' && op.pinned?.length && !op.revision) throw capyLost()
  const reauthorize = async () => {
    if ((await authorize())?.revision !== account.revision) throw capyLost('connection_changed')
  }
  const data = await capyRead(op, account.open(), get, send, reauthorize).catch(
    (error: unknown) => {
      throw capyFailure(error)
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
  const view = capyView(key, get)
  const { secret, filterText, display, opaque, show, live, readCaptain } = view

  if (op.kind === 'capy-captains') {
    const query = new URLSearchParams({ limit: '100' })

    if (op.cursor) query.set('cursor', opaque(op.cursor))
    const page = captainPage.parse(await get(`/captains?${query.toString()}`, key))
    const chosen = await Promise.all([...new Set(op.pinned ?? [])].map(readCaptain))

    return {
      items: page.items.filter(live).map(show),
      chosen: chosen.flatMap((row) => (row ? [show(row)] : [])),
      cursor: page.cursor && opaque(page.cursor),
    }
  }

  const id = opaque(op.captain)
  const path = `/threads/${id}` as const
  const requireTarget = () => requireCapyTarget(op, key, get, view)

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
    const page = await capyPage(path, op, key, get, view)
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
        // Only an app that asked is told of files, or of a message that is nothing but files.
        const files =
          op.files && item.source === 'assistant' ? messageFiles(item, view).map(shownFile) : []

        if (!text && !files.length) return []
        seen.add(item.id)

        const clientKey = item.source === 'user' ? item.clientKey : undefined
        const delivered = files.length ? { files, ...sentAt(item) } : {}

        return [
          {
            id: opaque(item.id),
            source: item.source,
            text,
            ...(clientKey && { clientKey }),
            ...delivered,
          },
        ]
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
        ...view.attention(front),
      })),
    }
  }
  const frontId = opaque(op.thread)
  const requireFront = async () => {
    if (!(await crew()).some((front) => front.id === frontId)) throw capyLost()
    const current = crewThread.parse(await get(`/threads/${frontId}`, key))

    if (current.id !== frontId || !matchesCrew(current) || current.captain?.jamId !== id)
      throw capyLost()
  }

  await requireFront()
  const query = new URLSearchParams({ limit: '50' })

  if (op.after) query.set('after', opaque(op.after))
  const page = z
    .object({ items: z.array(child).max(200), cursor: capySubagentCursor.nullable() })
    .parse(await get(`/threads/${frontId}/subagents?${query}`, key))

  if (page.items.some((item) => item.threadId !== frontId || item.projectId !== op.projectId))
    throw capyLost()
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
