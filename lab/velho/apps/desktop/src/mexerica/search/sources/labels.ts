import { t } from '../../../i18n'

import type { SourceKey } from './types'

const LABELS: Record<SourceKey, () => string> = {
  documents: () => t('Documents'),
  wiki: () => t('Wiki'),
  files: () => t('Files'),
  memories: () => t('Memories'),
  skills: () => t('Skills'),
  notes: () => t('Notes'),
}

export const sourceLabel = (key: SourceKey) => LABELS[key]()
