// Kept answers as the server's mexerica-saved-answers routes and use_saved_answer describe them.

export const SAVED_ANSWER_SCOPES = ['agent', 'project', 'team'] as const
export const SAVED_ANSWER_TEXT_MAX = 280

export type SavedAnswerScope = (typeof SAVED_ANSWER_SCOPES)[number]
export type SavedAnswerValue = { choices?: string[]; text?: string }

export type SavedAnswer = {
  id: string
  question: string
  /** What the question card explained under the question. */
  body?: string
  options: string[]
  multiSelect: boolean
  answer: SavedAnswerValue
  scope: SavedAnswerScope
  projectId?: string
  agentSessionId?: string
  agentName?: string
  keptBy: { userId: string; name?: string }
  /** Who last rewrote the answer; an empty id is an erased account. */
  editedBy?: { userId: string; name?: string }
  version: number
  createdAt: string
  updatedAt: string
  canManage: boolean
}

/** What `use_saved_answer` shows: the same answer, without who may change it. */
export type UsedSavedAnswer = Omit<SavedAnswer, 'canManage'>

export type SavedAnswerList = { items: SavedAnswer[]; paused: boolean }

export type SavedAnswerPlace = {
  canWrite: boolean
  name?: string
  agentSessionId?: string
  projectId?: string
  saved?: { id: string; version: number; answer: SavedAnswerValue }
}

/** Only the places that exist for this question are here. */
export type KeepableQuestion = {
  canKeep: boolean
  /** The words the server would keep. */
  said?: { question: string; body?: string; answer: SavedAnswerValue }
  places: Partial<Record<SavedAnswerScope, SavedAnswerPlace>>
}

export type SavedAnswerWhere = {
  scope: SavedAnswerScope
  projectId?: string
  agentSessionId?: string
}

export type SavedAnswerChange = {
  version: number
  answer?: SavedAnswerValue
  where?: SavedAnswerWhere
}

export type SavedAnswersWindowApi = {
  mexericaSavedAnswersOffered(teamId: string): Promise<boolean>
  mexericaSavedAnswers(teamId: string): Promise<SavedAnswerList>
  mexericaKeepableQuestion(teamId: string, requestId: string): Promise<KeepableQuestion>
  mexericaKeepAnswer(
    teamId: string,
    requestId: string,
    where: SavedAnswerWhere,
  ): Promise<SavedAnswer>
  mexericaChangeSavedAnswer(
    teamId: string,
    id: string,
    change: SavedAnswerChange,
  ): Promise<SavedAnswer>
  mexericaDeleteSavedAnswer(teamId: string, id: string): Promise<void>
}

export const savedAnswersPath = (teamId: string, rest = '') =>
  `/teams/${encodeURIComponent(teamId)}/mexerica-saved-answers${rest}`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
const texts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

function parseValue(value: unknown): SavedAnswerValue | null {
  if (!isObject(value)) return null
  if (texts(value.choices) && value.choices.length > 0) return { choices: value.choices }

  return text(value.text) ? { text: value.text as string } : null
}

/** A kept answer this app can read in full, or nothing. */
export function parseUsedSavedAnswer(value: unknown): UsedSavedAnswer | null {
  if (!isObject(value) || !isObject(value.keptBy)) return null
  const { id, question, options, version, createdAt, updatedAt } = value
  const answer = parseValue(value.answer)
  const scope = SAVED_ANSWER_SCOPES.find((known) => known === value.scope)
  const userId = text(value.keptBy.userId)

  if (!text(id) || !text(question) || !texts(options) || !answer || !scope || !userId) return null
  if (typeof version !== 'number' || !text(createdAt) || !text(updatedAt)) return null
  const name = text(value.keptBy.name)
  const editor = isObject(value.editedBy) ? value.editedBy : undefined
  const editorName = text(editor?.name)

  return {
    id: id as string,
    question: question as string,
    ...(text(value.body) ? { body: value.body as string } : {}),
    options,
    multiSelect: value.multiSelect === true,
    answer,
    scope,
    ...(text(value.projectId) ? { projectId: value.projectId as string } : {}),
    ...(text(value.agentSessionId) ? { agentSessionId: value.agentSessionId as string } : {}),
    ...(text(value.agentName) ? { agentName: value.agentName as string } : {}),
    keptBy: { userId, ...(name ? { name } : {}) },
    ...(editor
      ? {
          editedBy: {
            userId: text(editor.userId) ?? '',
            ...(editorName ? { name: editorName } : {}),
          },
        }
      : {}),
    version,
    createdAt: createdAt as string,
    updatedAt: updatedAt as string,
  }
}

/** The kept answers an Agent's post says its turn used; whatever cannot be read is left out. */
export function usedAnswersOf(metadata: { source?: unknown; usedAnswers?: unknown }): {
  usedAnswers?: UsedSavedAnswer[]
} {
  if (metadata.source !== 'agent.thread' || !Array.isArray(metadata.usedAnswers)) return {}
  const usedAnswers = metadata.usedAnswers.flatMap((each) => parseUsedSavedAnswer(each) ?? [])

  return usedAnswers.length ? { usedAnswers } : {}
}

export function parseSavedAnswer(value: unknown): SavedAnswer {
  const answer = parseUsedSavedAnswer(value)

  if (!answer) throw new Error('Unreadable saved answer')

  return { ...answer, canManage: (value as { canManage?: unknown }).canManage === true }
}

/** An answer this app cannot read is an error, never an empty list. */
export function parseSavedAnswerList(value: unknown): SavedAnswerList {
  if (!isObject(value) || !Array.isArray(value.items)) throw new Error('Unreadable saved answers')

  return {
    items: value.items.flatMap((item) =>
      parseUsedSavedAnswer(item) ? [parseSavedAnswer(item)] : [],
    ),
    paused: value.paused === true,
  }
}

function parsePlace(value: unknown): SavedAnswerPlace | null {
  if (!isObject(value) || value.exists !== true) return null
  const saved = isObject(value.saved) ? value.saved : undefined
  const answer = saved && parseValue(saved.answer)

  return {
    canWrite: value.canWrite === true,
    ...(text(value.name) ? { name: value.name as string } : {}),
    ...(text(value.agentSessionId) ? { agentSessionId: value.agentSessionId as string } : {}),
    ...(text(value.projectId) ? { projectId: value.projectId as string } : {}),
    ...(saved && answer && text(saved.id) && typeof saved.version === 'number'
      ? { saved: { id: saved.id as string, version: saved.version, answer } }
      : {}),
  }
}

function parseSaid(value: unknown): KeepableQuestion['said'] | null {
  const answer = isObject(value) && parseValue(value.answer)

  if (!answer || !text(value.question)) return null

  return {
    question: value.question as string,
    ...(text(value.body) ? { body: value.body as string } : {}),
    answer,
  }
}

export function parseKeepableQuestion(value: unknown): KeepableQuestion {
  const places: KeepableQuestion['places'] = {}
  const said = isObject(value) && parseSaid(value.said)

  if (!isObject(value) || value.canKeep !== true || !isObject(value.places) || !said)
    return { canKeep: false, places }
  for (const scope of SAVED_ANSWER_SCOPES) {
    const place = parsePlace(value.places[scope])

    if (place) places[scope] = place
  }

  return { canKeep: Object.values(places).some((place) => place.canWrite), said, places }
}
