// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseOptionDetails } from '../../../mexerica/option-images/model.ts'
import { stripPhotoMarkers } from '../../../mexerica/decision-answer-files/photoText.ts'

import type { DecisionAnswer } from '../../../api/agent-chat-types.ts'
import type { OptionDetail } from '../../../mexerica/option-images/model.ts'

/** One question of a decision card: its choices, and whether several may be picked. */
export type DecisionQuestion = {
  question: string
  options: string[]
  multiSelect: boolean
  optionDetails?: OptionDetail[]
}

/** A card's own questions as the agent sent them. */
export type DecisionFormInput = {
  question: string
  options: string[]
  multiSelect?: boolean
  questions?: DecisionQuestion[]
  optionDetails?: OptionDetail[]
}

/** The questions a card answers: its own `questions`, or the one it asks. */
export function formQuestions(card: DecisionFormInput): DecisionQuestion[] {
  if (card.questions?.length) return card.questions

  return [
    {
      question: card.question,
      options: card.options,
      multiSelect: card.multiSelect === true,
      ...(card.optionDetails && { optionDetails: card.optionDetails }),
    },
  ]
}

/**
 * The options a click answers, which keys choose: those of one question with one answer, read
 * from the question itself; none for a multi-select or several questions, which Send answers,
 * nor for one with a picture to look at before answering.
 */
export function clickOptions(questions: readonly DecisionQuestion[]): string[] | undefined {
  const [first] = questions

  const one = questions.length === 1 && first && !first.multiSelect

  return one && !first.optionDetails?.some((detail) => detail.image) ? first.options : undefined
}

/** Text on one line, as the written-out list has it. */
function oneLine(text: string) {
  return text.replace(/\s+/g, ' ').trim()
}

/** The backend's `writtenQuestions`: the questions as markdown after a `---` separator, one line each. */
export function writtenQuestions(questions: readonly DecisionQuestion[]): string {
  const list = questions
    .map(({ question, options, multiSelect }, index) =>
      [
        `**${String(index + 1)}. ${oneLine(question)}**${multiSelect ? ' (any number)' : ''}`,
        ...options.map((option) => `- ${oneLine(option)}`),
      ].join('\n'),
    )
    .join('\n\n')

  return `\n\n---\n\n${list}`
}

/**
 * The body the agent wrote, without the list the backend writes out after it
 * for clients that do not render `questions`: dropped only when the body ends
 * with exactly that list, so a `---` of the agent's own always stays.
 */
export function ownBody(
  body: string | undefined,
  questions: readonly DecisionQuestion[] | undefined,
) {
  const written = questions?.length ? writtenQuestions(questions) : undefined

  return written && body?.endsWith(written)
    ? body.slice(0, -written.length).trim() || undefined
    : body
}

/** Where a form stands on one question: its picked options, or "Other" picked and the words under it. */
export type QuestionState = { picked: string[]; other: boolean; words: string }

/** A form's state before anything is picked: a question with nothing to pick shows its field, when it takes words. */
export function initialStates(
  questions: readonly DecisionQuestion[],
  typeable: boolean,
): QuestionState[] {
  return questions.map((q) => ({
    picked: [],
    other: typeable && q.options.length === 0,
    words: '',
  }))
}

/** The same for any card: a question a click answers opens its field from a button. */
export function blankStates(questions: readonly DecisionQuestion[], typeable: boolean) {
  return clickOptions(questions)
    ? [{ picked: [], other: false, words: '' }]
    : initialStates(questions, typeable)
}

export function matchingPlaces(
  before: readonly DecisionQuestion[],
  after: readonly DecisionQuestion[],
): number[] {
  return after.map(({ question }) =>
    before.filter((q) => q.question === question).length === 1 &&
    after.filter((q) => q.question === question).length === 1
      ? before.findIndex((q) => q.question === question)
      : -1,
  )
}

export function placesBefore(
  before: readonly DecisionQuestion[],
  after: readonly DecisionQuestion[],
  matching = matchingPlaces(before, after),
) {
  return matching.map((same, index) => {
    if (same >= 0) return same
    const old = before.at(index)?.question
    const next = after[index]?.question
    const replaced =
      old !== undefined &&
      before.filter((q) => q.question === old).length === 1 &&
      after.filter((q) => q.question === next).length === 1 &&
      !before.some((q) => q.question === next) &&
      !after.some((q) => q.question === old)

    return replaced ? index : -1
  })
}

/**
 * A form's state once the Bot changed what it asks: nothing is picked, and the words typed stay
 * with their question, or in their place when that question is worded in another way. A field that
 * was only there because its question had no options closes, unless it has words, or some are being
 * dictated in it (`dictating`, its place).
 */
export function keepWords(
  states: readonly QuestionState[],
  before: readonly DecisionQuestion[],
  after: readonly DecisionQuestion[],
  typeable: boolean,
  dictating?: number,
  matching = matchingPlaces(before, after),
  places = placesBefore(before, after, matching),
): QuestionState[] {
  return blankStates(after, typeable).map((blank, index) => {
    const from = places[index]
    const typed = states[from]

    if (!typed) return blank
    const chosen = before[from]?.options.length || typed.words.trim() !== '' || from === dictating

    return {
      picked: [],
      other: typeable && (blank.other || (typed.other && Boolean(chosen))),
      words:
        matching[index] >= 0 && after[index]?.options.length === 0
          ? typed.words
          : stripPhotoMarkers(typed.words),
    }
  })
}

/** A question is answered by its words when "Other" is picked, by its picks otherwise. */
export function isAnswered(state: QuestionState) {
  return state.other ? state.words.trim() !== '' : state.picked.length > 0
}

/** How many questions are still unanswered. */
export function unanswered(states: readonly QuestionState[]) {
  return states.filter((state) => !isAnswered(state)).length
}

/** What a form answers: words or picks, never both, alone for one question or one entry per question. */
export function formAnswer(states: readonly QuestionState[]): DecisionAnswer {
  const one = ({ picked, other, words }: QuestionState) =>
    other ? { text: words.trim() } : { choices: [...picked] }

  return states.length === 1 ? one(states[0]) : { questions: states.map(one) }
}

/** `list` with its `index` entry replaced. */
export function replaceAt<T>(list: readonly T[], index: number, value: T): T[] {
  return list.map((entry, at) => (at === index ? value : entry))
}

/** A question after tapping `option`: one at a time, or any number; it unpicks "Other". */
export function pickOption(
  state: QuestionState,
  option: string,
  multiSelect: boolean,
): QuestionState {
  const { picked } = state

  if (picked.includes(option)) return { ...state, picked: picked.filter((o) => o !== option) }

  return { ...state, picked: multiSelect ? [...picked, option] : [option], other: false }
}

/** A question after tapping "Other": picking it unpicks the options; its words stay either way. */
export function toggleOther(state: QuestionState): QuestionState {
  return state.other ? { ...state, other: false } : { ...state, picked: [], other: true }
}

/** Parses a card's `questions` from a stored call or request, dropping malformed entries. */
export function parseDecisionQuestions(value: unknown): DecisionQuestion[] | undefined {
  if (!Array.isArray(value)) return undefined
  const questions = value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return []
    const { question, options, multiSelect, optionDetails } = entry as Record<string, unknown>
    const details = parseOptionDetails(optionDetails)

    if (typeof question !== 'string' || !question.trim()) return []

    return [
      {
        question: question.trim(),
        options: Array.isArray(options)
          ? options.filter((o): o is string => typeof o === 'string' && o.trim() !== '')
          : [],
        multiSelect: multiSelect === true,
        ...(details && { optionDetails: details }),
      },
    ]
  })

  return questions.length > 0 ? questions : undefined
}
