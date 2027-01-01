import { t } from '../../i18n'

import { readyOf } from './ready'

import type { PartStatus } from '../delegation-card/delegation'

/** What a branch holds, in words: only what asks for the person, failed or is going on. */
export function BranchSummary({
  ends,
  ready = false,
  most = Number.POSITIVE_INFINITY,
}: {
  ends: readonly PartStatus[]
  /** Says first how many are ready. */
  ready?: boolean
  /** No more than this many facts, the most important ones. */
  most?: number
}) {
  const count = (status: PartStatus) => ends.filter((one) => one === status).length
  const waiting = count('waiting')
  const failed = count('failed')
  const running = count('running')
  const facts = [
    ready && { key: 'ready', text: readyOf(ends) },
    waiting > 0 && {
      key: 'waiting',
      tone: 'font-semibold text-status-attention',
      text:
        waiting === 1
          ? t('1 waiting for you|project')
          : t('{n} waiting for you|project', { n: waiting }),
    },
    failed > 0 && {
      key: 'failed',
      tone: 'font-semibold text-status-danger',
      text: failed === 1 ? t('1 failed') : t('{count} failed', { count: failed }),
    },
    running > 0 && { key: 'running', text: t('{count} running', { count: running }) },
  ].filter((fact) => fact !== false)

  return facts.slice(0, most).map((fact, index) => (
    <span key={fact.key}>
      {index > 0 && ' · '}
      <span className={fact.tone}>{fact.text}</span>
    </span>
  ))
}
