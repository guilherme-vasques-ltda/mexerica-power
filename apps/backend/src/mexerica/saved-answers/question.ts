// Whether an answered question can be kept, and what each place already holds for it, so the app
// offers it only when keeping would work and replaces a kept answer instead of meeting a conflict.
import { AppError } from '@/lib/errors'
import { memoryAllowed } from '@/mexerica/memory-control/settings'
import { mongoProjectStore } from '@/mexerica/projects/store'

import { accessTo } from './access'
import { agentOf } from './agent'
import { answered } from './service'
import { savedAnswers, targetOf } from './store'

import type { Person } from './access'
import type { Answer, Place } from './store'

export type QuestionPlace = {
  exists: boolean
  canWrite: boolean
  name?: string
  agentSessionId?: string
  projectId?: string
  saved?: { id: string; version: number; answer: Answer }
}

const NOWHERE: QuestionPlace = { exists: false, canWrite: false }

async function placeState(
  person: Person,
  key: string,
  place: Place,
  details: () => Promise<Partial<QuestionPlace>>,
): Promise<QuestionPlace> {
  const access = await accessTo(person, place)

  if (!access.see) return NOWHERE
  const row = await savedAnswers().findOne({
    teamId: person.teamId,
    kind: 'answer',
    target: targetOf(person.teamId, place),
    keptKey: key,
  })

  return {
    exists: true,
    canWrite: access.write,
    ...(await details()),
    ...(row ? { saved: { id: row._id, version: row.version, answer: row.answer } } : {}),
  }
}

/** Anything keeping would refuse reads as `canKeep: false` alone, never why. */
export async function keepableQuestion(person: Person, requestId: string) {
  const found = await answered(person, requestId).catch((error: unknown) => {
    if (error instanceof AppError) return null
    throw error
  })

  if (!found) return { canKeep: false }
  const { conversation, family, key, question, body, answer } = found
  const allowed = await Promise.all(
    family.map((one) => memoryAllowed(person.userId, person.teamId, one.sessionId)),
  )

  if (!allowed.every(Boolean)) return { canKeep: false }
  const agent = await agentOf(conversation)
  const projectId = conversation.mexericaProjectId
  const places = {
    agent: agent?._id
      ? await placeState(
          person,
          key,
          { scope: 'agent', conversationObjectId: agent._id },
          async () => ({ name: agent.title, agentSessionId: agent.sessionId }),
        )
      : NOWHERE,
    project: projectId
      ? await placeState(person, key, { scope: 'project', projectId }, async () => ({
          name: (await mongoProjectStore.get(person.teamId, projectId))?.name,
          projectId,
        }))
      : NOWHERE,
    team: await placeState(person, key, { scope: 'team' }, async () => ({})),
  }

  return {
    canKeep: Object.values(places).some((place) => place.canWrite),
    // The words keeping would store, so the app shows those and not its own reading of the card.
    said: { question, ...(body ? { body } : {}), answer },
    places,
  }
}
