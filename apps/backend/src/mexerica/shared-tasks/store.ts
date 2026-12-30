import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { fenceQuestionRun } from '@/mexerica/workflows/person-question-access'

import {
  absent,
  eligible,
  fenceAccounts,
  fenceTeam,
  participant,
  readTask,
  relation,
  sideOf,
  taskAudience,
  teamLimit,
  visible,
} from './access'
import { ensureSharedTaskIndexes, retainedSharedTasks, sharedTasks } from './collection'
import { fenceQuestionBindings, invalidAnswer } from './person-question'
import { nextStatus } from './rules'

import type { Actor, WritingActor } from './access'
import type { Binding, Receipt } from './collection'
import type { TaskAction } from './rules'
import type { ClientSession } from 'mongodb'

type Text = { title: string; description: string }
type Create = Text & { assigneeId: string; joinedAt: string; key: string }
type Change = { action: TaskAction; revision: number; key: string; text?: Text; answer?: number }

const editLimit = 20
const conflict = () => new AppError(409, 'shared_task_conflict', 'The task has changed')

function digest(input: object) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex')
}

async function replay(
  actor: Actor,
  binding: Binding,
  key: string,
  hash: string,
  session: ClientSession,
) {
  const other = taskAudience(actor)
  const row = await sharedTasks().findOne(
    {
      teamId: actor.teamId,
      $or: (['sender', 'assignee'] as const).map((side) => ({
        ...participant(binding, side),
        ...(other ? { [`${side === 'sender' ? 'assignee' : 'sender'}.userId`]: other } : {}),
        receipts: { $elemMatch: { by: side, key } },
      })),
    },
    { session },
  )

  if (!row) return null
  await readTask(actor, binding, row._id, session)
  const receipt = row.receipts.find((r) => r.key === key && r.by === sideOf(row, actor))

  if (receipt?.digest !== hash) throw conflict()

  return { id: row._id, revision: receipt.revision }
}

export async function checkTaskCapacity(
  actor: Actor,
  binding: Binding,
  target: Binding,
  counterpart: ObjectId | null,
  session: ClientSession,
) {
  const options = { session, limit: teamLimit }
  const team = { teamId: actor.teamId, ...retainedSharedTasks }
  const countFor = (member: Binding) =>
    sharedTasks().countDocuments(
      { ...team, $or: [participant(member, 'sender'), participant(member, 'assignee')] },
      options,
    )
  const full = counterpart
    ? (await sharedTasks().countDocuments(team, options)) >= teamLimit
    : (await countFor(binding)) >= teamLimit || (await countFor(target)) >= teamLimit

  if (full) throw new AppError(409, 'shared_task_limit', 'The shared task limit has been reached')
}

export async function createSharedTask(actor: WritingActor, input: Create) {
  const { key, title, description, assigneeId, joinedAt } = input
  const recipient = new ObjectId(assigneeId)
  const hash = digest({ title, description, assigneeId, joinedAt })
  const id = new ObjectId()
  let result = { id, revision: 1 }

  const allowed = taskAudience(actor)

  if (actor.userId.equals(recipient) || (allowed && !allowed.equals(recipient))) throw absent()
  await ensureSharedTaskIndexes()
  await withTransaction(async (session) => {
    const { team, binding, counterpart } = await fenceTeam(actor, session)

    const target = eligible(team, recipient)

    if (
      (counterpart && !counterpart.equals(recipient)) ||
      !target ||
      target.joinedAt.toISOString() !== joinedAt
    )
      throw absent()
    const checkDeadline = await fenceAccounts(session, [binding.userId, recipient])
    const saved = await replay(actor, binding, key, hash, session)

    if (saved) {
      result = saved

      return
    }
    await checkTaskCapacity(actor, binding, target, counterpart, session)
    const at = new Date()

    await sharedTasks().insertOne(
      {
        _id: id,
        teamId: actor.teamId,
        sender: { userId: binding.userId, joinedAt: binding.joinedAt, seenVersion: 1 },
        assignee: { userId: target.userId, joinedAt: target.joinedAt, seenVersion: 0 },
        title,
        description,
        status: 'todo',
        revision: 1,
        updatedAt: at,
        history: [{ type: 'create', by: 'sender', at }],
        receipts: [{ by: 'sender', key, digest: hash, revision: 1 }],
      },
      { session },
    )
    await checkDeadline()
    result = { id, revision: 1 }
  })

  return result
}

export async function changeSharedTask(actor: WritingActor, id: ObjectId, input: Change) {
  const { action, revision, key, text, answer } = input
  const hash = digest({ task: id.toHexString(), action, revision, text, answer })
  let result = { id, revision: revision + 1 }

  await withTransaction(async (session) => {
    const { team, binding } = await fenceTeam(actor, session)
    const row = await readTask(actor, binding, id, session)

    const checkDeadline = row.question
      ? await fenceQuestionBindings(row, team, session)
      : await fenceAccounts(session, [row.sender.userId, row.assignee.userId])
    const saved = await replay(actor, binding, key, hash, session)

    if (saved) {
      result = saved

      return
    }
    const side = sideOf(row, actor)
    const other = side === 'sender' ? row.assignee : row.sender
    const current = eligible(team, other.userId)

    if (
      row.revision !== revision ||
      other.revokedAt ||
      current?.joinedAt.getTime() !== other.joinedAt.getTime()
    )
      throw conflict()
    const answering = row.question && action === 'answer'

    if (row.question) {
      if (
        row.status !== 'todo' ||
        !(answering ? side === 'assignee' : action === 'cancel' && side === 'sender')
      )
        throw conflict()
      if (answering && invalidAnswer(answer, row.question.field))
        throw new AppError(400, 'invalid_question_answer', 'Provide a permitted answer')
      await fenceQuestionRun(row, team, session)
    }
    const status = answering ? 'done' : nextStatus(row.status, relation(side), action)

    if (!status) throw conflict()
    if (
      action === 'edit' &&
      row.history.filter((event) => event.type === 'edit').length >= editLimit
    )
      throw new AppError(409, 'shared_task_limit', 'The shared task edit limit has been reached')
    const after = revision + 1
    const at = new Date()
    const receipt: Receipt = { by: side, key, digest: hash, revision: after }

    await sharedTasks().updateOne(
      { ...visible(actor, binding), _id: id, revision },
      {
        $set: {
          ...text,
          status,
          updatedAt: at,
          [`${side}.seenVersion`]: after,
          ...(answering ? { 'question.answer': answer } : {}),
        },
        ...(status === 'done' || status === 'cancelled'
          ? { $currentDate: { closedAt: true } }
          : {}),
        $inc: { revision: 1 },
        $push: { history: { type: action, by: side, at }, receipts: receipt },
      },
      { session },
    )
    await checkDeadline()
    result = { id, revision: after }
  })

  return result
}

export async function seeSharedTask(actor: WritingActor, id: ObjectId, version: number) {
  await withTransaction(async (session) => {
    const { binding, team } = await fenceTeam(actor, session)
    const row = await readTask(actor, binding, id, session)

    const checkDeadline = row.question
      ? await fenceQuestionBindings(row, team, session)
      : await fenceAccounts(session, [row.sender.userId, row.assignee.userId])

    if (version > row.revision) throw conflict()
    await sharedTasks().updateOne(
      { ...visible(actor, binding), _id: id },
      { $max: { [`${sideOf(row, actor)}.seenVersion`]: version } },
      { session },
    )
    await checkDeadline()
  })
}
