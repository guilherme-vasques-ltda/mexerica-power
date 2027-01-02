// A message in a project's conversation (MEP-2716): stored first, then one run for each Agent it
// asks. Asking again with the same message runs only what did not answer.
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { reserveKeyCheck } from '@/mexerica/voice/key-store'

import { callableAgent } from '../agents/members'

import { holdTalk, requireTalk } from './access'
import { newAttempt, runTalk, talkRunDeps } from './run'
import {
  PROJECT_SEAT,
  STALE_MS,
  TALK_LIMITS,
  setupTalkIndexes,
  talkMessageId,
  talkMessages,
  talkRuns,
} from './store'

import type { TalkScope } from './access'
import type { TalkRunDeps } from './run'
import type { TalkRunDoc } from './store'
import type { ClientSession } from 'mongodb'

export type TalkSend = {
  messageId: string
  text: string
  agentIds: string[]
  /** The app could not be sure of the copy its computer holds: answer without reading it. */
  noFiles?: boolean
}

const duplicate = (error: unknown) => (error as { code?: unknown }).code === 11000

const full = () =>
  new AppError(409, 'project_talk_full', 'This conversation reached its size limit')

async function requireRoom({ teamId, projectId }: TalkScope, session?: ClientSession) {
  const kept = await talkMessages().countDocuments({ teamId, projectId }, { session })

  if (kept >= TALK_LIMITS.messages) throw full()
}

/** Counted on the database, so the limit holds across servers and restarts. */
async function requireBudget({ userId }: TalkScope, asks: number) {
  for (let spent = 0; spent < asks; spent++)
    if (!(await reserveKeyCheck(`project-talk:${userId}`, TALK_LIMITS.perMinute, 60_000)))
      throw new AppError(429, 'project_talk_busy', 'Too many messages. Try again in a minute')
}

async function keepMessage(scope: TalkScope, { messageId, text }: TalkSend) {
  const _id = talkMessageId(scope.projectId, messageId)
  const kept = () => talkMessages().findOne({ _id }, { projection: { userId: 1 } })

  if (!(await kept())) {
    const { sender } = await createMessageMetadata(scope.userId, 'nuphos')

    try {
      await withTransaction(async (session) => {
        const seq = await holdTalk(scope, session)

        // Counted after the project is held, so two sends cannot both take the last place.
        await requireRoom(scope, session)
        await talkMessages().insertOne(
          {
            _id,
            teamId: scope.teamId,
            projectId: scope.projectId,
            seq,
            userId: scope.userId,
            name: sender.displayName,
            text,
            createdAt: new Date(),
          },
          { session },
        )
      })
    } catch (error) {
      if (!duplicate(error)) throw error
    }
  }
  if ((await kept())?.userId !== scope.userId)
    throw new AppError(409, 'project_talk_message_taken', 'This message id is already used')
}

/** The run to start now, or null when this one is answering or has answered. */
async function claim(scope: TalkScope, messageId: string, agentId: string) {
  const _id = `${talkMessageId(scope.projectId, messageId)}:${scope.userId}:${agentId}`
  const now = new Date()
  const run: TalkRunDoc = {
    _id,
    ...scope,
    messageId,
    agentId,
    state: 'running',
    attempt: newAttempt(),
    createdAt: now,
    updatedAt: now,
  }

  try {
    await talkRuns().insertOne(run)

    return run
  } catch (error) {
    if (!duplicate(error)) throw error
  }

  return talkRuns().findOneAndUpdate(
    {
      _id,
      $or: [
        { state: { $in: ['failed', 'no_ai', 'no_computer', 'unsupported_ai'] } },
        { state: 'running', updatedAt: { $lt: new Date(now.getTime() - STALE_MS) } },
      ],
    },
    { $set: { state: 'running', attempt: run.attempt, updatedAt: now } },
    { returnDocument: 'after' },
  )
}

/** Resolves once the message and its runs are on record; `done` once every answer is over. */
export async function sendToTalk(
  scope: TalkScope,
  send: TalkSend,
  deps: TalkRunDeps = talkRunDeps,
): Promise<{ done: Promise<unknown> }> {
  await requireTalk(scope)
  const agentIds = [...new Set(send.agentIds)]

  for (const id of agentIds)
    if (id !== PROJECT_SEAT && !(await callableAgent(id, scope)))
      throw new AppError(409, 'project_agent_unavailable', 'This Agent cannot answer here now')
  await setupTalkIndexes()
  await requireBudget(scope, Math.max(1, agentIds.length))
  await requireRoom(scope)
  await keepMessage(scope, send)
  const runs: TalkRunDoc[] = []

  for (const agentId of agentIds) {
    const run = await claim(scope, send.messageId, agentId)

    if (run) runs.push(run)
  }
  const done = Promise.all(runs.map((run) => runTalk(scope, run, deps, !send.noFiles))).catch(
    (error: unknown) => {
      logError('mexerica.projects.talk_settle_failed', error, { team_id: scope.teamId })
    },
  )

  return { done }
}
