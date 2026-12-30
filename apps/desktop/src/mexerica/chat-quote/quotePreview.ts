import { stripMarkdown } from '../../lib/agentStopNotification.ts'

/** A quote as plain text. Words the author only quoted stay between quotation marks. */
export function quotePreview(text: string): string {
  const plain = stripMarkdown(text)

  return plain && /^ {0,3}>/u.test(text) ? `“${plain}”` : plain
}
