import { t } from '../../i18n/index.ts'
import { stripMarkdown } from '../../lib/agentStopNotification.ts'

/**
 * A quote as plain text, and whose words it shows. A post that only quotes someone starts with the
 * quote mark: its author is named as the one who quoted, and the words stay between quotation marks.
 */
export function quotePreview({ authorName, text }: { authorName: string; text: string }) {
  const plain = stripMarkdown(text)

  return plain && /^ {0,3}>/u.test(text)
    ? { text: `“${plain}”`, quotedBy: t('Excerpt quoted by {name}', { name: authorName }) }
    : { text: plain }
}
