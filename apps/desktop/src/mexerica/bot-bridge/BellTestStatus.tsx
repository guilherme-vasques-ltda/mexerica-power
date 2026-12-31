// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../../i18n'

import { ago, isDate } from './connectionState'
import { useNow } from './stateText'

import type { BellTestView } from '../../../shared/mexerica/bot-bridge-receipts'

function testText(test: BellTestView, now: number) {
  switch (test.status) {
    case 'scheduled':
      return t('Test scheduled')
    case 'accepted':
      return isDate(test.completedAt)
        ? t('Notice accepted {time}', { time: ago(test.completedAt, now, locale) })
        : t('Notice accepted')
    case 'rejected':
      return t('Grok rejected the test notice')
    case 'unreachable':
      return t('Could not reach Grok for the test')
  }
}

export function BellTestStatus({ test }: { test: BellTestView }) {
  const text = testText(test, useNow())
  const failed = test.status === 'rejected' || test.status === 'unreachable'

  return text ? (
    <p role="status" className={failed ? 'text-status-warning' : 'text-secondary'}>
      {text}
    </p>
  ) : null
}
