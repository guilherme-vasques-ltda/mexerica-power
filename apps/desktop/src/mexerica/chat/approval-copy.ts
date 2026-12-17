// What the chat says about a tool call and its approval, in plain words (MEP-983): one line
// with what the Bot wants to do, a card that says it in one sentence and a button that names it.
import { t } from '../../i18n/index.ts'

const MAX_ACTION = 60

/** The step title as it reads inside a sentence or a button: lowercased first word, kept short. */
export function approvalAction(label: string | null | undefined): string | null {
  const text = label?.replace(/\s+/gu, ' ').trim()

  if (!text) return null
  const [first = '', second = ''] = [...text]
  const lead = second && second === second.toLocaleLowerCase() ? first.toLocaleLowerCase() : first
  const action = lead + text.slice(first.length)

  return action.length > MAX_ACTION ? `${action.slice(0, MAX_ACTION - 1).trimEnd()}…` : action
}

export function approvalSentence(action: string | null): string {
  return action
    ? t('Needs your OK to {action}. Nothing runs before that.', { action })
    : t('Needs your OK before it continues. Nothing runs before that.')
}

export function approveButtonText(action: string | null): string {
  return action ? t('Approve: {action}', { action }) : t('Approve once')
}

/** The call's input without the `label` it already shows as its line; undefined when nothing else is left. */
export function detailsInput(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('label' in input))
    return input
  const { label: _label, ...rest } = input as Record<string, unknown>

  return Object.keys(rest).length ? rest : undefined
}
