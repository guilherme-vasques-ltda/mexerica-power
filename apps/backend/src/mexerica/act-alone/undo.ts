// Puts back what an action changed, only while nothing changed after it: later work always stays.
import { isDeepStrictEqual } from 'node:util'

import { config } from '@/config'
import { setConversationAvatar } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { opId, services } from '../personal-areas-tools/run-shared'

import { findAction, markUndone } from './store'

import type { AloneKind } from './kinds'
import type { AloneAction, Scope } from './store'
import type { Fields as NoteFields } from '../personal-notes/model'
import type { Fields as PersonFields } from '../personal-people/model'
import type { Item } from '../personal-tasks/model'

/** True when what was there before is back, whoever put it back. */
type Undo = (scope: Scope, action: AloneAction) => Promise<boolean>

/** The item changed or went away since; any other refusal is a failure to report as one. */
const MOVED = new Set([
  'personal_notes_conflict',
  'personal_notes_gone',
  'personal_people_conflict',
  'personal_tasks_conflict',
  'not_found',
])

async function unlessMoved(write: Promise<unknown>, back: () => Promise<boolean>) {
  try {
    await write

    return true
  } catch (error) {
    if (error instanceof AppError && MOVED.has(error.code)) return back()
    throw error
  }
}

const ownerOf = (scope: Scope) => ({ ...scope, server: config.auth.publicBaseUrl })
const holds = (now: object | undefined, before: object) =>
  now !== undefined &&
  Object.entries(before).every(([key, value]) =>
    isDeepStrictEqual((now as Record<string, unknown>)[key], value),
  )

const note: Undo = (scope, { target: id, rev: baseRev = 0, before }) => {
  const owner = ownerOf(scope)
  const { notes } = services()
  const base = { id, baseRev, opId: opId() }

  return unlessMoved(
    notes.apply(
      owner,
      before
        ? { ...base, kind: 'note.edit', fields: before as NoteFields }
        : { ...base, kind: 'note.delete' },
    ),
    async () => {
      const now = await notes.read(owner, id).catch((error: unknown) => {
        if (error instanceof AppError && MOVED.has(error.code)) return undefined
        throw error
      })

      return before ? holds(now, before) : !now
    },
  )
}

const person: Undo = (scope, { target: id, rev: baseRev = 0, before }) => {
  const owner = ownerOf(scope)
  const { people } = services()
  const base = { id, baseRev, opId: opId() }

  return unlessMoved(
    people.apply(
      owner,
      before
        ? { ...base, kind: 'person.edit', fields: before as PersonFields }
        : { ...base, kind: 'person.delete' },
    ),
    async () => {
      const now = (await people.snapshot(owner)).people.find((row) => row.id === id)

      return before ? holds(now, before) : !now
    },
  )
}

/** The whole task as it was, its repeat and the hour it falls on included. */
const task: Undo = (scope, { target: id, rev: baseRev = 0, before }) => {
  const owner = ownerOf(scope)
  const { tasks } = services()
  const item = before as Item

  return unlessMoved(
    tasks.apply(owner, { kind: 'item.restore', id, baseRev, opId: opId(), item }),
    async () => {
      const now = (await tasks.snapshot(owner)).items.find((row) => row.id === id)

      return now !== undefined && isDeepStrictEqual({ ...now, rev: item.rev }, item)
    },
  )
}

const botFace: Undo = async ({ userId, teamId }, { target, before, after }) => {
  const face = String(before)

  return (
    (await setConversationAvatar(target, face, userId, undefined, after)) ||
    Boolean(
      await agentConversations().findOne(
        { sessionId: target, userId, teamId, avatar: face },
        { projection: { _id: 1 } },
      ),
    )
  )
}

type Name = { title: string; manual: boolean }

const rename: Undo = async ({ userId, teamId }, { target, before, after }) => {
  const { title, manual } = before as Name
  const mine = { sessionId: target, userId, teamId, avatar: { $exists: false } }
  const { matchedCount } = await agentConversations().updateOne(
    { ...mine, title: after },
    manual ? { $set: { title } } : { $set: { title }, $unset: { titleManuallySet: '' } },
  )

  return (
    matchedCount > 0 ||
    Boolean(await agentConversations().findOne({ ...mine, title }, { projection: { _id: 1 } }))
  )
}

const UNDO: Record<AloneKind, Undo> = { note, person, bot_face: botFace, rename, task }

/** Called only by the person's own signed-in app. Doing it twice is the same as once. */
export async function undoAction(scope: Scope, id: string) {
  const action = await findAction(scope, id)

  if (!action) throw new AppError(404, 'berga_action_missing', 'This action is no longer kept.')
  if (action.state === 'done') {
    if (!(await UNDO[action.kind](scope, action)))
      throw new AppError(409, 'berga_action_changed', 'It changed after this action.')
    await markUndone(scope, id)
  }

  return { state: 'undone' as const }
}
