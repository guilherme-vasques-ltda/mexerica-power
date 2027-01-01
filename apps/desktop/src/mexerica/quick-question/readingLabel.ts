import { t } from '../../i18n'

import type { QuickQuestionReading } from '../../../shared/mexerica/quick-question.ts'

export function readingLabel(reading: QuickQuestionReading): string {
  return {
    found: t('Found in search'),
    partial: t('Partial read'),
    consulted: t('Page consulted'),
  }[reading]
}
