// What the chat says about a tool call and its approval, in plain words (MEP-983): one line
// with what the Bot wants to do, a card that says it in one sentence and a button that names it.
import { t } from '../../i18n/index.ts'
import { isProgressLabel } from '../tool-labels.ts'

const MAX_ACTION = 60

/**
 * The step title as the card quotes it, kept short; null when it only says a tool is in use, which
 * is no action to approve. Quoted as written, it reads right whatever its language and word form.
 */
export function approvalAction(label: string | null | undefined): string | null {
  const text = label?.replace(/\s+/gu, ' ').trim()

  if (!text || isProgressLabel(text)) return null

  return text.length > MAX_ACTION ? `${text.slice(0, MAX_ACTION - 1).trimEnd()}…` : text
}

export function approvalSentence(action: string | null): string {
  return action
    ? t('Needs your OK: “{action}”. Nothing runs before that.', { action })
    : t('Needs your OK before it continues. Nothing runs before that.')
}

export function approveButtonText(action: string | null): string {
  return action ? t('Approve: {action}', { action }) : t('Approve once')
}

/** What a computer action does, in plain words: its tool's name never shows. */
export function computerActionText(tool: string): string {
  switch (tool.replace(/^(?:chrome|mac)_/u, '')) {
    case 'open':
    case 'navigate':
      return t('Open a web page')
    case 'list_tabs':
      return t('See the open tabs')
    case 'read':
      return t('Read a web page')
    case 'click':
      return t('Click on the page')
    case 'type':
    case 'type_text':
      return t('Type text')
    case 'press_key':
      return t('Press a key')
    case 'scroll':
      return t('Scroll the page')
    case 'show':
      return t('Show a tab')
    case 'close':
      return t('Close a tab')
    default:
      return t('Control the screen')
  }
}

/** The call's input without the `label` it already shows as its line; undefined when nothing else is left. */
export function detailsInput(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  // A computer action whose details the server withheld: only its tool's name is left.
  if (
    'arguments' in input &&
    input.arguments === '[REDACTED]' &&
    Object.keys(input).every((key) => key === 'tool' || key === 'arguments')
  )
    return undefined
  if (!('label' in input)) return input
  const { label: _label, ...rest } = input as Record<string, unknown>

  return Object.keys(rest).length ? rest : undefined
}
