// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseOptionDetails } from '../../../mexerica/option-images/model.ts'

import { parseConnectRequest, parseSecretRequest } from './connectCardModel.ts'
import { parseDecisionQuestions } from './decisionFormModel.ts'

import type { DecisionQuestion } from './decisionFormModel.ts'
import type { OptionDetail } from '../../../mexerica/option-images/model.ts'

/** Any other `request_user_decision`: its question card, with the options as replies. */
export function parseChoiceRequest(value: unknown): {
  category: string
  question: string
  body?: string
  options: string[]
  multiSelect?: boolean
  questions?: DecisionQuestion[]
  files?: string[]
  optionDetails?: OptionDetail[]
} | null {
  if (
    !value ||
    typeof value !== 'object' ||
    parseConnectRequest(value) ||
    parseSecretRequest(value)
  )
    return null
  const record = value as Record<string, unknown>
  const { category, question, body, options, multiSelect, questions, files } = record
  const parsedQuestions = parseDecisionQuestions(questions)
  const optionDetails = parseOptionDetails(record.optionDetails)

  if (typeof question !== 'string' || !question.trim()) return null

  return {
    category: typeof category === 'string' ? category : '',
    question: question.trim(),
    ...(typeof body === 'string' && body.trim() ? { body: body.trim() } : {}),
    options: Array.isArray(options)
      ? options.filter((o): o is string => typeof o === 'string' && o.trim() !== '')
      : [],
    ...(multiSelect === true ? { multiSelect: true } : {}),
    ...(parsedQuestions ? { questions: parsedQuestions } : {}),
    ...(optionDetails ? { optionDetails } : {}),
    // Checked by the server as finished transfer groups.
    ...(Array.isArray(files) && files.length ? { files: files as string[] } : {}),
  }
}
