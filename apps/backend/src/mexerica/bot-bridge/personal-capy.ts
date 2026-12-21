import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { block, line } from '../plugins/redact'

import { AgentApiError, readCapy } from './agent-clients'
import { agentAccounts, personalCapyAccount } from './agents'
import { member } from './store'

import type { Scope } from './store'

export const capyId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)
export const capyRevision = z.string().regex(/^[\w:.-]{1,36}$/u)
export const capyEvent = z.string().regex(/^[\w-]{13,26}$/u)
export const capyCursor = z.string().regex(/^\d{1,15}:[A-Za-z0-9_-]{1,100}$/u)
export const capySubagentCursor = z.string().regex(/^[\x21-\x7e]{1,200}$/u)

const status = z.enum(['working', 'waiting', 'idle', 'failed', 'archived'])
const thread = z.object({ id: capyId, projectId: capyId.nullable(), status, archived: z.boolean() })
const captain = thread.extend({ name: z.string(), description: z.string().nullish() })
const crewThread = thread.extend({ title: z.string().nullable() })
const child = z.object({
  id: capyId,
  threadId: capyId,
  subagentPath: z.string().regex(/^\d{1,3}(?:\.\d{1,3}){0,8}$/u),
  status: status.or(z.literal('done')),
  title: z.string().nullable(),
  archived: z.boolean(),
})
const message = z.object({
  id: z.string().max(100),
  source: z.string(),
  sender: z.unknown().optional(),
  text: z.string(),
  authorName: z.string().nullish(),
  createdAt: z.string().max(64),
})

const lost = () => new AppError(409, 'agent_unauthorized', 'Acesso ao Capy indisponível.')

function authFailure(error: unknown): never {
  if (error instanceof AgentApiError && (error.kind === 'unauthorized' || error.status === 404))
    throw lost()
  throw error
}

export type PersonalCapyOp =
  | { kind: 'capy-captains'; revision?: string; cursor?: string }
  | { kind: 'capy-select'; revision: string; captain: string; selected: boolean }
  | { kind: 'capy-history'; revision: string; captain: string; after?: string }
  | { kind: 'capy-crew'; revision: string; captain: string }
  | { kind: 'capy-subagents'; revision: string; captain: string; thread: string; after?: string }

export async function personalCapy(
  scope: Scope,
  op: PersonalCapyOp,
  checkSession: () => Promise<void>,
) {
  const account = await personalCapyAccount(scope)
  await checkSession()
  if (!account) {
    if (op.kind === 'capy-captains' && !op.revision) return { connected: false as const }
    throw lost()
  }

  const { key, revision, filter } = account
  if (op.revision !== undefined && op.revision !== revision) throw lost()
  const data = await capyRead(op, key, account.selected).catch(authFailure)
  const refreshed =
    op.kind === 'capy-select' &&
    op.selected &&
    account.selected.length >= 10 &&
    !account.selected.includes(op.captain)
      ? await availableSelection(account.selected, key, readCapy).catch(authFailure)
      : null

  await member(scope)
  if (op.kind === 'capy-select') {
    await checkSession()
    if (refreshed) {
      if (refreshed.length >= 10) throw lost()
      const updated = await agentAccounts().updateOne(
        { ...filter, capySelected: account.selected },
        { $set: { capySelected: [...refreshed, op.captain] } },
      )
      if (!updated.matchedCount) throw lost()
      return { ok: true }
    }
    const updated = await agentAccounts().updateOne(
      op.selected
        ? {
            ...filter,
            $or: [{ 'capySelected.9': { $exists: false } }, { capySelected: op.captain }],
          }
        : filter,
      op.selected
        ? { $addToSet: { capySelected: op.captain } }
        : { $pull: { capySelected: op.captain } },
    )
    if (!updated.matchedCount) throw lost()
  } else if (
    !(await agentAccounts().findOne(
      op.kind === 'capy-captains' ? filter : { ...filter, capySelected: op.captain },
      { projection: { _id: 1 } },
    ))
  ) {
    throw lost()
  }

  await checkSession()
  return op.kind === 'capy-captains' ? { ...data, connected: true as const, revision } : data
}

async function getCaptain(id: string, key: string, get: typeof readCapy) {
  const raw = captain.parse(await get(`/captains/${encodeURIComponent(id)}`, key))
  if (raw.id !== id) throw new Error('Resposta inválida.')
  if (raw.archived || raw.status === 'archived') return null
  return raw
}

async function visibleCaptain(id: string, key: string, get: typeof readCapy) {
  return getCaptain(id, key, get).catch((error: unknown) => {
    if (error instanceof AgentApiError && error.status === 404) return null
    throw error
  })
}

export async function availableSelection(ids: string[], key: string, get: typeof readCapy) {
  const current = await Promise.all(ids.map((id) => visibleCaptain(id, key, get)))
  return current.flatMap((item) => (item ? [item.id] : []))
}

export async function capyRead(
  op: PersonalCapyOp,
  key: string,
  selected: string[],
  get = readCapy,
) {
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
    selected: selected.includes(raw.id),
  })
  const requireCaptain = async (id: string) => {
    const raw = await getCaptain(id, key, get)
    if (!raw) throw lost()
    return raw
  }

  if (op.kind === 'capy-captains') {
    const query = new URLSearchParams({ limit: '100' })
    if (op.cursor) query.set('cursor', op.cursor)
    const page = z
      .object({ items: z.array(captain).max(100), cursor: capyCursor.nullable() })
      .parse(await get(`/captains?${query}`, key))
    const visible = page.items.filter((item) => !item.archived && item.status !== 'archived')
    const seen = new Map(visible.map((item) => [item.id, item]))
    const chosen = op.cursor
      ? []
      : await Promise.all(selected.map((id) => seen.get(id) ?? visibleCaptain(id, key, get)))
    return {
      items: visible.map(show),
      chosen: chosen.filter((raw) => raw !== null).map(show),
      cursor: page.cursor && opaque(page.cursor),
    }
  }

  if (op.kind === 'capy-select') {
    if (op.selected) await requireCaptain(op.captain)
    return { ok: true }
  }

  if (!selected.includes(op.captain)) throw lost()
  const root = await requireCaptain(op.captain)
  const path = `/threads/${encodeURIComponent(root.id)}` as const
  if (op.kind === 'capy-history') {
    const query = new URLSearchParams({ limit: '40' })
    if (op.after) query.set('after', op.after)
    const current = thread.parse(await get(path, key))
    if (current.id !== root.id || current.projectId !== root.projectId || current.archived)
      throw lost()
    const page = z
      .object({ items: z.array(message).max(200), cursor: capyEvent.nullable() })
      .parse(await get(`${path}/messages?${query}`, key))
    const seen = new Set<string>()
    return {
      captain: show(root),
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

  const crew = z
    .object({ items: z.array(crewThread) })
    .parse(await get(`/captains/${encodeURIComponent(root.id)}/crew`, key))
  const open = crew.items.filter(
    (front) =>
      front.id !== root.id &&
      front.projectId === root.projectId &&
      !front.archived &&
      front.status !== 'archived',
  )
  if (op.kind === 'capy-crew')
    return {
      items: open.slice(0, 100).map((front) => ({
        id: opaque(front.id),
        title: display(front.title ?? '', 100),
        status: front.status,
      })),
      more: open.length > 100,
    }

  if (!open.some((front) => front.id === op.thread)) throw lost()
  const query = new URLSearchParams({ limit: '50' })
  if (op.after) query.set('after', op.after)
  const page = z
    .object({ items: z.array(child).max(200), cursor: capySubagentCursor.nullable() })
    .parse(await get(`/threads/${encodeURIComponent(op.thread)}/subagents?${query}`, key))
  if (page.items.some((item) => item.threadId !== op.thread)) throw lost()
  return {
    cursor: page.cursor && opaque(page.cursor),
    items: page.items
      .filter((item) => !item.archived)
      .map((item) => ({
        id: opaque(item.id),
        path: item.subagentPath,
        title: display(item.title ?? '', 100),
        status: item.status,
      })),
  }
}
