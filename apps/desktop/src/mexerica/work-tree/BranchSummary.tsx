import { t } from '../../i18n'

import type { PartStatus } from '../delegation-card/delegation'

/** What a branch holds, in words: only what asks for the person, failed or is going on. */
export function BranchSummary({ ends }: { ends: readonly PartStatus[] }) {
  const count = (status: PartStatus) => ends.filter((one) => one === status).length
  const waiting = count('waiting')
  const failed = count('failed')
  const running = count('running')
  const facts = [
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

  return facts.map((fact, index) => (
    <span key={fact.key}>
      {index > 0 && ' · '}
      <span className={fact.tone}>{fact.text}</span>
    </span>
  ))
}
