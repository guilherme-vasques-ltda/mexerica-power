// What a person does with their kept answers: keep, list, change and delete.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { plainAnswer } from '@/mexerica/berga/answer-suggestions'
import { lockMemoryPreferences, preferences } from '@/mexerica/memory-control/settings'
import { indexes } from '@/mexerica/notebooks/store'

import { accessTo } from './access'
import { agentOf, withRoot } from './agent'
import { answerHash, keptKey, placeOf, savedAnswers, sensitiveAnswer, targetOf } from './store'
import { viewsFor } from './view'

import type { Person } from './access'
import type { Answer, Place, SavedAnswer, Scope } from './store'
import type { SavedAnswerView } from './view'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { ClientSession, Filter } from 'mongodb'

export type Where = { scope: Scope; projectId?: string; agentSessionId?: string }

const unavailable = () => new AppError(404, 'not_found', 'Saved answer or question not found')
const denied = () => new AppError(403, 'forbidden', 'Not allowed to keep or change this answer')
const conflict = () =>
  new AppError(409, 'conflict', 'This answer is already kept there or has changed. Reload.')
const refused = () =>
  new AppError(400, 'invalid_request', 'This question is one only you can answer each time')

async function placeFor(
  person: Person,
  where: Where,
  defaults: { projectId?: string; agentSessionId?: string },
): Promise<Place> {
  if (where.scope === 'team') return { scope: 'team' }
  if (where.scope === 'project') {
    const projectId = where.projectId ?? defaults.projectId

    if (!projectId) throw new AppError(400, 'invalid_request', 'Choose a project')

    return { scope: 'project', projectId }
  }
  const sessionId = where.agentSessionId ?? defaults.agentSessionId
  const conversation = sessionId
    ? await agentConversations().findOne({ sessionId, ...person })
    : undefined
  const agent = conversation ? await agentOf(conversation) : undefined

  if (!agent?._id) throw denied()

  return { scope: 'agent', conversationObjectId: agent._id }
}

/** A pause, a temporary task or an ignored source, of the conversation or of its Agent. */
async function lockSources(
  person: Person,
  source: SavedAnswer['source'],
  count: number,
  session: ClientSession,
) {
  const sessions = [source.sessionId, ...(count > 1 ? [source.rootSessionId!] : [])]

  for (const sessionId of sessions)
    if (!(await lockMemoryPreferences(person, sessionId, session))) throw denied()
}

async function mayWrite(person: Person, place: Place) {
  if (!(await accessTo(person, place)).write) throw denied()
}

/** Every write: permission is read again after the staged write, so a removal rolls it back. */
async function write<T>(run: (session: ClientSession) => Promise<T>): Promise<T> {
  let result!: T

  try {
    await withTransaction(async (session) => {
      result = await run(session)
    })
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) throw conflict()
    throw error
  }

  return result
}

/** The question and the answer come from the closed request, never from who calls. */
export async function answered(person: Person, requestId: string) {
  const conversation = await agentConversations().findOne({
    ...person,
    'closedInputRequests.id': requestId,
  })
  const closed = conversation?.closedInputRequests?.find((entry) => entry.id === requestId)

  if (!conversation || !closed?.stated?.card || closed.stated.by !== person.userId)
    throw unavailable()
  const family = await withRoot(conversation)

  // What a cited Agent asked in a project's side conversation is not kept (MEP-2961).
  if (conversation.projectVisit) throw unavailable()
  if (family.some((one) => one.mexericaChromeReadAt))
    throw new AppError(403, 'forbidden', 'This conversation read your browser: nothing is kept')
  const { card, choices, text } = closed.stated
  const request = {
    id: requestId,
    category: 'preference',
    question: closed.question,
    ...card,
    askedAt: closed.stated.at,
    status: 'open',
  } as InputRequest
  const key = keptKey(request)
  const said = {
    question: closed.question,
    ...(card.body ? { body: card.body } : {}),
    options: card.options ?? [],
    answer: { ...(choices ? { choices } : { text }) },
  }

  if (!key || sensitiveAnswer(said)) throw refused()

  return { conversation, family, key, multiSelect: card.multiSelect === true, ...said }
}

export async function keepAnswer(person: Person, requestId: string, where: Where) {
  await indexes()
  const row = await write(async (session) => {
    const { conversation, family, key, ...said } = await answered(person, requestId)
    const { sessionId, botTopicOf } = conversation
    const source = { sessionId, ...(botTopicOf ? { rootSessionId: botTopicOf } : {}) }

    await lockSources(person, source, family.length, session)
    const place = await placeFor(person, where, {
      projectId: conversation.mexericaProjectId,
      agentSessionId: sessionId,
    })

    await mayWrite(person, place)
    const target = targetOf(person.teamId, place)
    const now = new Date()
    const kept: SavedAnswer = {
      _id: randomUUID(),
      kind: 'answer',
      teamId: person.teamId,
      target,
      ...place,
      source,
      authorId: person.userId,
      hashes: [answerHash(target, key)],
      keptKey: key,
      ...said,
      version: 1,
      createdAt: now,
      updatedAt: now,
    }

    await savedAnswers().insertOne(kept, { session })
    await mayWrite(person, place)

    return kept
  })

  return viewsFor(person).view(row)
}

export async function listAnswers(person: Person, filter: Partial<Where>) {
  // Shown while paused too, so what is kept can still be removed.
  const { paused } = await preferences(person)
  const query: Filter<SavedAnswer> = {
    teamId: person.teamId,
    kind: 'answer',
    $or: [{ scope: { $in: ['project', 'team'] } }, { authorId: person.userId }],
    ...(filter.scope ? { scope: filter.scope } : {}),
    ...(filter.projectId ? { projectId: filter.projectId } : {}),
  }

  if (filter.agentSessionId) {
    const place = await placeFor(person, { ...filter, scope: 'agent' }, {})

    query.target = targetOf(person.teamId, place)
  }
  const rows = await savedAnswers().find(query).sort({ updatedAt: -1 }).limit(500).toArray()
  const views = viewsFor(person)
  const items: SavedAnswerView[] = []

  for (const row of rows) if (await views.sees(row)) items.push(await views.view(row))

  return { items, paused }
}

async function held(person: Person, id: string, session: ClientSession) {
  const row = await savedAnswers().findOne(
    { _id: id, teamId: person.teamId, kind: 'answer' },
    { session },
  )

  if (!row || !(await accessTo(person, placeOf(row))).see) throw unavailable()
  await mayWrite(person, placeOf(row))

  return row
}

function changedAnswer(row: SavedAnswer, answer: Answer): Answer {
  const request = { options: row.options } as InputRequest
  const said = plainAnswer(request, answer)

  if (!said || (!row.multiSelect && (said.choices?.length ?? 0) > 1))
    throw new AppError(400, 'invalid_request', 'Pick from the options or write a short answer')
  if (sensitiveAnswer({ ...row, answer: said })) throw refused()

  return said
}

const words = ({ choices, text }: Answer) => JSON.stringify([choices ?? [], text ?? ''])

export async function changeAnswer(
  person: Person,
  id: string,
  change: { version: number; answer?: Answer; where?: Where },
) {
  await indexes()
  const row = await write(async (session) => {
    const before = await held(person, id, session)

    const { rootSessionId } = before.source

    await lockSources(person, before.source, rootSessionId ? 2 : 1, session)
    if (before.version !== change.version) throw conflict()
    const place = change.where ? await placeFor(person, change.where, before) : placeOf(before)

    await mayWrite(person, place)
    const target = targetOf(person.teamId, place)
    const { projectId: _project, conversationObjectId: _agent, ...rest } = before
    const answer = change.answer ? changedAnswer(before, change.answer) : before.answer
    const after: SavedAnswer = {
      ...rest,
      ...place,
      target,
      hashes: [answerHash(target, before.keptKey)],
      answer,
      ...(words(answer) === words(before.answer) ? {} : { editorId: person.userId }),
      version: before.version + 1,
      updatedAt: new Date(),
    }
    const written = await savedAnswers().replaceOne({ _id: id, version: before.version }, after, {
      session,
    })

    if (!written.modifiedCount) throw conflict()
    await mayWrite(person, placeOf(before))
    await mayWrite(person, place)

    return after
  })

  return viewsFor(person).view(row)
}

/** Works while memory is paused too: removing is never what a pause is there to stop. */
export async function deleteAnswer(person: Person, id: string): Promise<void> {
  await write(async (session) => {
    const row = await held(person, id, session)

    await savedAnswers().deleteOne({ _id: row._id }, { session })
    await mayWrite(person, placeOf(row))
  })
}
