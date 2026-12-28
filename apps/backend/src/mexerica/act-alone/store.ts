// What was done without asking, with what its undo needs, and the person's choice to be asked first.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { ALONE_DAYS, ALONE_KINDS } from './kinds'

import type { AloneKind } from './kinds'
import type { Change } from '../personal-areas-tools/run-shared'

export type Scope = { teamId: string; userId: string }
export type Actor = Scope & {
  sessionId: string
  /** The Bot that acted; `berga` when it was Berga, absent for a plain Task. */
  botId?: string
}

export type AloneAction = Actor & {
  _id: string
  kind: AloneKind
  /** `started` until the change itself is confirmed: such a row is never shown nor undone. */
  state: 'started' | 'done' | 'undone'
  /** Absent when the person answered a card for it. */
  alone?: true
  title: string
  /** What was replaced, as the person sees it; absent when it only added. */
  changes?: Change[]
  /** The note, contact, Bot or conversation it changed. */
  target: string
  /** What was there before; null when the action created it. Dropped once undone. */
  before?: unknown
  /** The revision or value the action left: the undo runs only while it is still there. */
  rev?: number
  after?: string
  at: Date
  undoneAt?: Date
  purgeAt: Date
}

export type NewAction = Pick<
  AloneAction,
  'kind' | 'alone' | 'title' | 'changes' | 'target' | 'before' | 'after'
>

type Settings = Scope & { _id: string; off?: boolean; ask?: AloneKind[]; updatedAt: Date }

export const aloneActions = () => db().collection<AloneAction>('mexerica_alone_actions')
const aloneSettings = () => db().collection<Settings>('mexerica_alone_settings')
const owner = ({ teamId, userId }: Scope) => ({ teamId, userId })

export async function setupAloneIndexes() {
  await Promise.all([
    aloneActions().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    aloneActions().createIndex({ teamId: 1, userId: 1, at: -1 }),
  ])
}

/** `kinds`: what this server lets the person choose, so an app never offers a switch it would refuse. */
export type AloneSettings = { off: boolean; ask: AloneKind[]; kinds: readonly AloneKind[] }

export async function readAloneSettings(scope: Scope): Promise<AloneSettings> {
  const row = await aloneSettings().findOne(owner(scope))

  return {
    off: row?.off === true,
    ask: ALONE_KINDS.filter((kind) => row?.ask?.includes(kind)),
    kinds: ALONE_KINDS,
  }
}

/** One switch at a time, so two open windows never undo each other's choice. */
export async function saveAloneSettings(
  scope: Scope,
  change: { off: boolean } | { kind: AloneKind; ask: boolean },
): Promise<AloneSettings> {
  const base = { ...owner(scope), updatedAt: new Date() }

  await aloneSettings().updateOne(
    { _id: `${scope.teamId}:${scope.userId}` },
    'off' in change
      ? { $set: { ...base, off: change.off } }
      : change.ask
        ? { $set: base, $addToSet: { ask: change.kind } }
        : { $set: base, $pull: { ask: change.kind } },
    { upsert: true },
  )

  return readAloneSettings(scope)
}

/** Whether the person wants to be asked first about this kind of action. */
export async function asksFirst(scope: Scope, kind: AloneKind): Promise<boolean> {
  const { off, ask } = await readAloneSettings(scope)

  return off || ask.includes(kind)
}

export const unrecorded = () =>
  new AppError(503, 'alone_unrecorded', 'This could not be recorded, so nothing was changed.')

/**
 * Runs `write` with its undo on record. The record goes first: with `strict`, what cannot be
 * recorded is not done. `write` returns the new revision, or null when `after` guards the undo.
 */
export async function recorded<R extends number | null>(
  actor: Actor,
  { strict, ...action }: NewAction & { strict?: boolean },
  write: () => Promise<R>,
): Promise<{ rev: R; actionId?: string }> {
  const { teamId, userId, sessionId, botId } = actor
  const at = new Date()
  const _id = randomUUID()
  const kept = await aloneActions()
    .insertOne({
      ...action,
      _id,
      teamId,
      userId,
      sessionId,
      ...(botId ? { botId } : {}),
      state: 'started',
      at,
      purgeAt: new Date(at.getTime() + ALONE_DAYS * 86_400_000),
    })
    .then(
      () => true,
      (error: unknown) => {
        logError('mexerica.alone.record_failed', error, { kind: action.kind })
        if (strict) throw unrecorded()

        return false
      },
    )
  let rev: R

  try {
    rev = await write()
  } catch (error) {
    if (kept)
      await aloneActions()
        .deleteOne({ _id })
        .catch(() => undefined)
    throw error
  }
  if (!kept) return { rev }
  const done = await aloneActions()
    .updateOne({ _id }, { $set: { state: 'done', ...(rev === null ? {} : { rev }) } })
    .catch((error: unknown) => {
      logError('mexerica.alone.finish_failed', error, { kind: action.kind })

      return null
    })

  return { rev, ...(done?.matchedCount ? { actionId: _id } : {}) }
}

const settled = { $in: ['done', 'undone'] as AloneAction['state'][] }

export const findAction = (scope: Scope, id: string) =>
  aloneActions().findOne({ _id: id, ...owner(scope), state: settled })

export async function markUndone(scope: Scope, id: string) {
  await aloneActions().updateOne(
    { _id: id, ...owner(scope), state: 'done' },
    { $set: { state: 'undone', undoneAt: new Date() }, $unset: { before: '' } },
  )
}
