import { t } from '../../i18n/index.ts'

/** The question on the card of a paid Treg use, shown whole: the tool, the price, the limit and what is sent. */
export function tregApprovalQuestion(toolName: string, input: unknown): string | null {
  if (!/(?:^|__|: )treg_call$/u.test(toolName)) return null
  const title = input && typeof input === 'object' ? (input as { title?: unknown }).title : null

  return typeof title === 'string' && title !== '' ? title : null
}

/** What the chat shows while a Bot uses a paid Treg tool, in the app's language. */
export function tregToolLabel(tool: string): string | null {
  if (tool === 'treg_call') return t('Use a paid Treg tool')
  if (tool === 'treg_answer') return t('Get a Treg result')

  return null
}
