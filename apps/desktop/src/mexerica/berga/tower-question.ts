// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { openInputRequests, isSnoozed } from '../../lib/agentInputRequests.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems'
import type { TowerItem } from './types'

export type TowerQuestion = {
  teamId: string
  sessionId: string
  id: string
  revision: number
  title: string
  question: string
  body?: string
  options: string[]
}

/** An exact, current Inbox match. The first row for a session is suitable only for navigation. */
export function towerQuestion(
  teamId: string,
  item: Pick<TowerItem, 'owned' | 'questionId' | 'sessionId'> | undefined,
  questions: readonly InboxQuestion[],
  now = Date.now(),
): TowerQuestion | undefined {
  if (!item?.owned || !item.questionId) return
  const matches = questions.filter(({ conversation }) => conversation.sessionId === item.sessionId)
  const row = matches[0]

  if (matches.length !== 1 || !row) return
  const { conversation, request } = row

  if (
    conversation.teamId !== teamId ||
    !conversation.isOwner ||
    conversation.readOnly ||
    conversation.archivedAt ||
    openInputRequests(conversation).length !== 1 ||
    request.id !== item.questionId ||
    request.status !== 'open' ||
    isSnoozed(request, now) ||
    request.category !== 'preference' ||
    request.multiSelect ||
    request.questions?.length ||
    request.files?.length ||
    request.fields?.length ||
    request.secretName ||
    request.providers?.length ||
    request.credentials?.length ||
    request.planId ||
    request.desktop ||
    request.mexericaConnect ||
    request.mexericaSettings ||
    request.risk ||
    request.toolCallId
  )
    return

  const { options, revision } = request

  if (
    !options ||
    options.length < 2 ||
    options.some((option) => !option.trim()) ||
    new Set(options).size !== options.length ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  )
    return

  return {
    teamId,
    sessionId: item.sessionId,
    id: request.id,
    revision,
    title: conversation.title,
    question: request.question,
    body: request.body,
    options,
  }
}
