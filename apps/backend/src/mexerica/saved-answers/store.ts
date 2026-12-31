// Kept answers live beside the notebooks, under a kind and a target of their own, so no reader of a
// notebook, a project note or a decision ever returns one. Only this folder reads them.
import { db } from '@/lib/db'
import { suggestionKey } from '@/mexerica/berga/answer-suggestions'
import { digest } from '@/mexerica/memory-control/settings'

import { onlyYesOrNo, sensitiveTexts } from './sensitive'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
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
  /** Where the answer was given, and its Agent when that was a topic: ignoring either stops it. */
  source: { sessionId: string; rootSessionId?: string }
  authorId: string
  /** Who last rewrote the answer, not who moved it; empty once that account is erased. */
  editorId?: string
  hashes: string[]
  question: string
  body?: string
  options: string[]
  multiSelect: boolean
  keptKey: string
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

/** The same words over another body are another question: the body says what the options mean. */
export function keptKey(request: InputRequest): string | null {
  const key = suggestionKey(request)
  const body = (request.body ?? '').normalize('NFKC').toLowerCase().split(/\s+/u).filter(Boolean)

  return key && digest(key, body.join(' '))
}

/** One live answer per question and place; never built from what was answered. */
export const answerHash = (target: string, key: string) => digest(target, key)

/** Whether someone else wrote any of what this row would tell. */
export const fromOthers = (row: Pick<SavedAnswer, 'authorId' | 'editorId'>, userId: string) =>
  row.authorId !== userId || (row.editorId !== undefined && row.editorId !== userId)

export function sensitiveAnswer(
  row: Pick<SavedAnswer, 'question' | 'body' | 'options' | 'answer'>,
): boolean {
  const { question, body, options, answer } = row

  const said = [...(answer.choices ?? []), ...(answer.text ? [answer.text] : [])]

  return (
    onlyYesOrNo(options) ||
    onlyYesOrNo(said) ||
    sensitiveTexts([question, body, ...options, ...said])
  )
}

export async function removeProjectAnswers(teamId: string, projectId: string): Promise<void> {
  await savedAnswers().deleteMany({ teamId, kind: 'answer', scope: 'project', projectId })
}
