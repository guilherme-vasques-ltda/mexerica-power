import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronDown } from 'lucide-react'

import { locale, t } from '../../../i18n'

import { confirmationStatusLabel } from './labels'

import type { ConfirmationReceipt, ConfirmationWait } from './model'

function receiptLabel(status: ConfirmationReceipt['status']): string {
  switch (status) {
    case 'received':
      return t('Confirmation received')
    case 'used':
      return t('Confirmation advanced the workflow')
    case 'needs_review':
      return confirmationStatusLabel('needs_review')
    case 'request_mismatch':
      return t('Ignored: different request')
    case 'expired':
      return t('Ignored: confirmation expired')
    case 'closed_attempt':
      return t('Ignored: this attempt already ended')
  }
}

function attemptLabel(attempt: number | null, round: number | null): string {
  if (attempt === null || round === null) return t('Attempt unknown')
  const number = new Intl.NumberFormat(locale)

  return [
    t('Attempt {number}', { number: number.format(attempt + 1) }),
    t('Wait period {number}', { number: number.format(round + 1) }),
  ].join(' · ')
}

function Moment({ label, at }: { label: string; at: string }) {
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return null
  const formatted = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date)

  return (
    <div className="flex flex-wrap gap-x-2">
      <dt>{label}</dt>
      <dd>
        <time dateTime={at} className="tabular-nums">
          {formatted}
        </time>
      </dd>
    </div>
  )
}

export function ConfirmationDetails({
  wait,
  deadline,
  history,
}: {
  wait?: ConfirmationWait
  deadline?: string | null
  history: readonly ConfirmationReceipt[]
}) {
  return (
    <div className="basis-full space-y-1.5 pt-1 text-[12px] text-secondary">
      {wait && (
        <>
          <p>{attemptLabel(wait.attempt, wait.round)}</p>
          {deadline && (
            <dl>
              <Moment label={t('Deadline')} at={deadline} />
            </dl>
          )}
        </>
      )}
      {history.length > 0 && (
        <Collapsible.Root>
          <Collapsible.Trigger className="group inline-flex cursor-pointer items-center gap-1 rounded text-start font-medium outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus">
            {t('Confirmation history')}
            <ChevronDown
              aria-hidden
              className="size-3.5 transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
            />
          </Collapsible.Trigger>
          <Collapsible.Panel className="t-acc-collapsible">
            <ul className="space-y-2 pt-1.5">
              {history.map((receipt, index) => (
                <li key={`${receipt.receivedAt}:${String(index)}`}>
                  <p className="font-medium text-main">{receiptLabel(receipt.status)}</p>
                  <p>{attemptLabel(receipt.attempt, receipt.round)}</p>
                  <dl className="text-tertiary">
                    <Moment label={t('Received at')} at={receipt.receivedAt} />
                    {receipt.usedAt && <Moment label={t('Used at')} at={receipt.usedAt} />}
                  </dl>
                </li>
              ))}
            </ul>
          </Collapsible.Panel>
        </Collapsible.Root>
      )}
    </div>
  )
}
