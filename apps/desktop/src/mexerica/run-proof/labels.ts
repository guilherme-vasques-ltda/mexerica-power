import { t } from '../../i18n/index.ts'
import { mexericaToolNoun, nativeToolLabel } from '../tool-labels.ts'

import type { ProofItem, ProofRow } from './proof.ts'

/** A row in words: "Files saved: 2". One form for every number, in every language. */
export function rowLabel({ key, count }: ProofRow): string {
  switch (key) {
    case 'failed':
      return t('Failures: {count}', { count })
    case 'unconfirmed':
      return t('Not confirmed: {count}', { count })
    case 'refused':
      return t('Not allowed: {count}', { count })
    case 'saved':
      return t('Files saved: {count}', { count })
    case 'sent':
      return t('Messages sent: {count}', { count })
    case 'commands':
      return t('Commands run: {count}', { count })
    case 'other':
      return t('Other actions: {count}', { count })
    case 'asked':
      return t('Questions for you: {count}', { count })
    case 'files':
      return t('Files read: {count}', { count })
    case 'pages':
      return t('Pages read: {count}', { count })
    case 'searches':
      return t('Web searches: {count}', { count })
  }
}

function kindLabel({ kind, tool }: ProofItem): string {
  switch (kind) {
    case 'file':
      return t('File')
    case 'page':
      return mexericaToolNoun('webfetch')
    case 'search':
      return mexericaToolNoun('websearch')
    case 'command':
      return mexericaToolNoun('bash')
    case 'message':
      return t('Message')
    case 'helper':
      return mexericaToolNoun('task')
    case 'action':
      return tool ? nativeToolLabel(tool) : mexericaToolNoun('')
  }
}

/** What one entry of a row was: a file's name, a page's site, or the kind of thing it was. */
export const itemLabel = (item: ProofItem): string => item.name ?? kindLabel(item)
