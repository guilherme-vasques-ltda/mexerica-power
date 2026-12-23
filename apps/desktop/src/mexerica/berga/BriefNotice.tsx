import clsx from 'clsx'
import { X } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { answerLabel, ruleEffect } from './brief-model'
import { shortTime } from './labels'

import type { BriefAnswer, BriefItem } from './contract'
import type { ReactNode } from 'react'

/** One private notice, with what was and was not checked behind it. */
export function BriefNotice({
  item,
  focus,
  pending,
  onOpen,
  onSeen,
  onAnswer,
  onDismiss,
  children,
}: {
  item: BriefItem
  focus: boolean
  pending: boolean
  onOpen?: () => void
  onSeen: () => void
  onAnswer: (answer: BriefAnswer) => void
  onDismiss: () => void
  /** A choice this notice offers, under its text. */
  children?: ReactNode
}) {
  const [checks, setChecks] = useState(false)
  const checksId = `berga-notice-checks-${item.id.replace(/[^\w-]/gu, '-')}`
  const hasChecks = item.verified.length > 0 || item.unverified.length > 0

  return (
    <li
      className={clsx(
        'flex items-start gap-2 rounded-md px-2 py-1.5',
        item.urgent && 'bg-status-attention/10',
      )}
    >
      {item.urgent && <StatusDot tone="warning" label={t('Urgent')} className="mt-1.5" />}
      <div className="min-w-0 flex-1 text-[12.5px]">
        <p className="font-medium text-primary">{item.title}</p>
        {item.detail && <p className="text-secondary">{item.detail}</p>}
        {item.held && (
          <p className="mt-0.5 inline-flex rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] text-secondary">
            {focus ? t('Held by focus') : t('Held by quiet hours')}
          </p>
        )}
        {checks && (
          <dl id={checksId} className="mt-1 flex flex-col gap-1">
            {item.verified.length > 0 && (
              <div>
                <dt className="text-[11px] font-medium text-secondary">{t('Verified')}</dt>
                {item.verified.map((line) => (
                  <dd key={line} className="text-primary">
                    {line}
                  </dd>
                ))}
              </div>
            )}
            {item.unverified.length > 0 && (
              <div>
                <dt className="text-[11px] font-medium text-status-warning">{t('Not verified')}</dt>
                {item.unverified.map((line) => (
                  <dd key={line} className="text-primary">
                    {line}
                  </dd>
                ))}
              </div>
            )}
          </dl>
        )}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-tertiary">
          {shortTime(item.at)}
          {hasChecks && (
            <button
              type="button"
              aria-expanded={checks}
              aria-controls={checksId}
              className="cursor-pointer font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
              onClick={() => {
                if (!checks) onSeen()
                setChecks(!checks)
              }}
            >
              {checks ? t('Hide what was checked') : t('What was checked')}
            </button>
          )}
          {onOpen && (
            <button
              type="button"
              className="cursor-pointer font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
              onClick={onOpen}
            >
              {t('Open')}
            </button>
          )}
        </p>
        {children && <div className="mt-1">{children}</div>}
        {item.answers && (
          <div
            role="group"
            aria-label={t('About notices like this')}
            className="-ms-2 mt-0.5 flex flex-wrap"
          >
            {item.answers.map((answer) => {
              const effect = t('Twice in a row: {effect}', { effect: ruleEffect({ answer }) })

              return (
                <Tooltip
                  key={answer}
                  content={effect}
                  trigger={
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-description={effect}
                      disabled={pending}
                      onClick={() => onAnswer(answer)}
                    />
                  }
                >
                  {answerLabel(answer)}
                </Tooltip>
              )
            })}
          </div>
        )}
      </div>
      <IconButton
        size="sm"
        label={t('Dismiss')}
        icon={<X aria-hidden />}
        disabled={pending}
        onClick={onDismiss}
      />
    </li>
  )
}
