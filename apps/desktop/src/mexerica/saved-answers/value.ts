import { pickedOptions } from '../../components/agent/panel/decisionNotice.ts'

import type { SavedAnswerValue } from '../../../shared/mexerica/saved-answers.ts'
import type { DecisionAnswer } from '../../api/agent-chat-types.ts'

export const answerText = ({ choices, text }: SavedAnswerValue) => choices?.join(', ') ?? text ?? ''

const canonical = ({ choices, text }: SavedAnswerValue) =>
  JSON.stringify([choices && [...choices].sort((a, b) => Number(a > b) - Number(a < b)), text])

export const sameValue = (a: SavedAnswerValue, b: SavedAnswerValue) => canonical(a) === canonical(b)

/**
 * What the person answered: what this window just sent, else what the server's notice recorded.
 * Files and several questions are never kept.
 */
export function answeredValue(
  options: readonly string[],
  sent: DecisionAnswer | undefined,
  recorded: string | undefined,
): SavedAnswerValue | null {
  if (sent) {
    if (sent.questions || sent.attachments?.length) return null
    if (sent.choices?.length) return sent.text ? null : { choices: sent.choices }

    return sent.text ? { text: sent.text } : null
  }
  if (!recorded) return null
  const choices = pickedOptions(options, recorded)

  return choices.length ? { choices } : { text: recorded }
}
