// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactAxLabel } from './decision-redaction.ts'
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.2.ts'

export type TextEffect = { role: string; characters: number; multiline: boolean }

/** Where a text goes: a field, or a date or a time with its parts, as the day and the minutes. */
const TAKES_TEXT = ['AXTextField', 'AXTextArea', 'AXComboBox', 'AXDateTimeArea', 'AXIncrementor']

export function describeSensitiveAction({ role, characters, multiline }: TextEffect) {
  if (!TAKES_TEXT.includes(role)) return undefined
  const size = characters === 1 ? '1 caractere' : String(characters) + ' caracteres'
  const lines = multiline ? ' em várias linhas' : ''

  return 'Inserir ' + size + lines + ' no campo indicado, substituindo a seleção, se houver.'
}

export function describeAction(
  intent: ActionIntent,
  formatText?: (effect: TextEffect) => string | undefined,
) {
  switch (intent.action) {
    case 'browser_type':
    case 'type_text': {
      const { text } = intent.args

      // The executor accepts at most 4096 UTF-16 units. Bind the full text only to the ticket.
      if (text.length > 4096) return undefined

      return formatText?.({
        role: intent.target.semantic.role,
        characters: Array.from(text).length,
        multiline: /[\r\n]/u.test(text),
      })
    }
    case 'browser_navigate': {
      const description = 'Abrir ' + new URL(intent.args.url).host + ' no Chrome isolado'

      return intent.args.url === intent.browser.origin + '/' &&
        redactAxLabel(description) === description
        ? description
        : undefined
    }
    case 'scroll':
      return intent.action + ' ' + intent.args.direction + ' ' + String(intent.args.amount)
    case 'click':
      return 'click (' + intent.args.button + ')'
    case 'show':
    case 'browser_click':
    case 'get_browser_state':
      return intent.action
  }
}
