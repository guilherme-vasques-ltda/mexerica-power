// Kept answers live beside the notebooks, under a kind and a target of their own, so no reader of a
// notebook, a project note or a decision ever returns one. Only this folder reads them.
import { db } from '@/lib/db'
import { digest } from '@/mexerica/memory-control/settings'

import { sensitiveTexts } from './sensitive'

import type { ObjectId } from 'mongodb'

export type Scope = 'agent' | 'project' | 'team'

export type Place =
  | { scope: 'agent'; conversationObjectId: ObjectId }
  | { scope: 'project'; projectId: string }
  | { scope: 'team' }

export type Answer = { choices?: string[]; text?: string }

export type SavedAnswer = {
  _id: string
  kind: 'answer'
  teamId: string
  target: string
  scope: Scope
  projectId?: string
  conversationObjectId?: ObjectId
  /** The conversation the answer was given in: ignoring it stops the answer being used. */
  source: { sessionId: string }
  authorId: string
  editorId?: string
  hashes: string[]
  question: string
  options: string[]
  multiSelect: boolean
  suggestionKey: string
  answer: Answer
  version: number
  createdAt: Date
  updatedAt: Date
}

export const savedAnswers = () => db().collection<SavedAnswer>('mexerica_notebook_entries')

export function placeOf(row: SavedAnswer): Place {
  if (row.scope === 'agent')
    return { scope: 'agent', conversationObjectId: row.conversationObjectId! }
  if (row.scope === 'project') return { scope: 'project', projectId: row.projectId! }

  return { scope: 'team' }
}

export function targetOf(teamId: string, place: Place): string {
  const owner =
    place.scope === 'agent'
      ? place.conversationObjectId.toHexString()
      : place.scope === 'project'
        ? place.projectId
        : ''

  return `answer:${place.scope}:${teamId}:${owner}`
}

/** One live answer per question and place; never built from what was answered. */
export const answerHash = (target: string, suggestionKey: string) => digest(target, suggestionKey)

export function sensitiveAnswer(
  row: Pick<SavedAnswer, 'question' | 'options' | 'answer'>,
  body?: string,
): boolean {
  const { question, options, answer } = row

  return sensitiveTexts([question, body, ...options, answer.text, ...(answer.choices ?? [])])
}

export async function removeProjectAnswers(teamId: string, projectId: string): Promise<void> {
  await savedAnswers().deleteMany({ teamId, kind: 'answer', scope: 'project', projectId })
}
