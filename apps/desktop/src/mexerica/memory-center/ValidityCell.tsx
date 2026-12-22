import clsx from 'clsx'
import { Check } from 'lucide-react'

import { StatusBadge } from '../../components/StatusBadge'
import { locale, t } from '../../i18n'

import { needsCheck, strengthLevel } from './freshness'

import type { Governance } from './contract'

const CELLS = [0, 1, 2, 3]

function explain(ratio: number | null, { validUntil, staleAfterDays }: Governance) {
  if (validUntil) return `${t('Valid until')} ${new Date(validUntil).toLocaleDateString(locale)}`
  if (ratio === null) return t('Never asks for a check.')
  const days = Math.max(1, Math.round(ratio * (staleAfterDays ?? 0)))

  return days === 1
    ? t('About 1 day left before it asks for a check.')
    : t('About {count} days left before it asks for a check.', { count: days })
}

function StrengthBar({ ratio, label }: { ratio: number | null; label: string }) {
  const level = strengthLevel(ratio)

  return (
    <span role="img" aria-label={label} title={label} className="inline-flex gap-0.5">
      {CELLS.map((cell) => (
        <span
          key={cell}
          className={clsx(
            'h-1.5 w-3 rounded-[2px]',
            cell < level ? 'bg-current' : 'bg-line-control',
          )}
        />
      ))}
    </span>
  )
}

export function ValidityCell({ governance }: { governance?: Governance }) {
  if (!governance) return <span className="text-tertiary">—</span>
  if (governance.expired) return <StatusBadge status={t('Expired')} tone="neutral" />
  if (governance.feedback === 'wrong') return <StatusBadge status={t('Incorrect')} tone="neutral" />
  if (needsCheck(governance))
    return (
      <span
        title={t('Not confirmed for more than {days} days.', {
          days: String(governance.staleAfterDays),
        })}
      >
        <StatusBadge status={t('Needs a check')} tone="warning" />
      </span>
    )
  const { freshnessRatio: ratio, feedback } = governance

  return (
    <span className="inline-flex items-center gap-1.5 text-tertiary">
      {ratio === undefined ? '—' : <StrengthBar ratio={ratio} label={explain(ratio, governance)} />}
      {feedback === 'useful' && (
        <span role="img" aria-label={t('Useful')} title={t('Useful')}>
          <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        </span>
      )}
    </span>
  )
}
