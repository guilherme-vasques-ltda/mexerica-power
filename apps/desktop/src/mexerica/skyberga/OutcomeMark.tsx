// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { CircleAlert, CircleCheck, CircleMinus, Eye } from 'lucide-react'

import type { ResultLine } from '../../../shared/mexerica/skyberga-result.ts'

/** The same mark in the conversation and on the bar. The words beside it say the same thing. */
export function OutcomeMark({
  outcome,
  size = 'size-3.5',
}: Pick<ResultLine, 'outcome'> & { size?: string }) {
  if (outcome === 'saved' || outcome === 'sent')
    return <CircleCheck aria-hidden className={clsx(size, 'text-status-success')} />
  if (outcome === 'uncertain' || outcome === 'noNotice')
    return <CircleAlert aria-hidden className={clsx(size, 'text-status-warning')} />
  const Icon = outcome === 'changed' || outcome === 'answered' ? Eye : CircleMinus

  return <Icon aria-hidden className={size} />
}
