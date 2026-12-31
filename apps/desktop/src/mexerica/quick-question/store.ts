import { useSyncExternalStore } from 'react'

import { accountLeft, accountScoped } from '../../app/accountStorage.ts'
import { parseAtlasError } from '../../api/errors.ts'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { QuickQuestionContractError, parseAnswer } from './parse.ts'
import { quickQuestionProblem } from './problems.ts'

import type {
  QuickQuestionAnswer,
  QuickQuestionRequest,
} from '../../../shared/mexerica/quick-question.ts'

export type QuickQuestionState = {
  draft: string
  search: boolean
  turn?: { question: string; answer: QuickQuestionAnswer }
  pending?: { id: string; question: string; search: boolean; pane?: string }
  failure?: { code?: string; search: boolean }
}

const EMPTY: QuickQuestionState = { draft: '', search: false }
/** Memory only, by account and team: nothing of a question is written anywhere. */
const states = new Map<string, QuickQuestionState>()
const listeners = new Set<() => void>()

export const quickQuestionScope = (teamId: string, userId: string) =>
  accountScoped(JSON.stringify([teamId, userId]))

const read = (scope: string) => states.get(scope) ?? EMPTY

export function updateQuickQuestion(scope: string, change: Partial<QuickQuestionState>): void {
  states.set(scope, { ...read(scope), ...change })
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const useQuickQuestionState = (scope: string) =>
  useSyncExternalStore(subscribe, () => read(scope))

/** With a `pane`, only the question that pane asked is stopped. */
export function cancelQuickQuestion(scope: string, pane?: string): void {
  const { id, pane: asker } = read(scope).pending ?? {}

  if (!id || (pane && asker !== pane)) return
  updateQuickQuestion(scope, { pending: undefined })
  void window.api.mexericaCancelQuickQuestion(id).catch(() => undefined)
}

export function newQuickQuestion(scope: string): void {
  cancelQuickQuestion(scope)
  updateQuickQuestion(scope, { draft: '', turn: undefined, failure: undefined })
}

function report(error: unknown) {
  const title = t('Could not answer your question')

  if (parseAtlasError(error).code !== undefined) {
    toast.apiError(title, error, { safeDescription: quickQuestionProblem })

    return
  }
  toast.apiError(title, error, {
    fallback:
      error instanceof QuickQuestionContractError
        ? t('Something went wrong')
        : t('Check your connection and try again.'),
  })
}

export async function askQuickQuestion(
  scope: string,
  request: Omit<QuickQuestionRequest, 'id' | 'previous' | 'question'>,
  pane?: string,
): Promise<void> {
  const { draft, turn, pending } = read(scope)
  const question = draft.trim()

  if (pending || !question || accountLeft()) return
  const id = window.crypto.randomUUID()
  const { search } = request
  /** A cancelled or replaced question's answer is dropped. */
  const current = () => read(scope).pending?.id === id && !accountLeft()

  updateQuickQuestion(scope, { pending: { id, question, search, pane }, failure: undefined })
  try {
    const result = await window.api.mexericaAskQuickQuestion({
      ...request,
      id,
      question,
      ...(turn ? { previous: { question: turn.question, answer: turn.answer.text } } : {}),
    })

    if (!current()) return
    const answer = parseAnswer(result, id)

    updateQuickQuestion(scope, { pending: undefined, draft: '', turn: { question, answer } })
  } catch (error) {
    if (!current()) return
    updateQuickQuestion(scope, {
      pending: undefined,
      failure: { code: parseAtlasError(error).code, search },
    })
    report(error)
  }
}
