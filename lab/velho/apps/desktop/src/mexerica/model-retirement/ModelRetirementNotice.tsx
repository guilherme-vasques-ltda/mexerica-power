// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// MEP-1467: says when the chosen model leaves the Anthropic API, and after that why it no longer
// answers. MEP-1562: says when it left the public model lists, and what could take its place.
// The choice stays the person's: only a click on a named model changes it.
import { CalendarClock, TriangleAlert, X } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'

import { retirementDate } from './retirement'

import type { AnthropicRetirement } from '../../../shared/mexerica/anthropic-retirement.ts'
import type { ReactNode } from 'react'

export function Notice({
  blocking,
  title,
  detail,
  children,
}: {
  /** Sending waits because of it. */
  blocking: boolean
  title: string
  detail: string
  children: ReactNode
}) {
  const titleId = useId()
  const Icon = blocking ? TriangleAlert : CalendarClock

  return (
    <div
      role={blocking ? 'alert' : 'group'}
      aria-labelledby={titleId}
      className="mb-2 flex flex-wrap items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
    >
      <Icon
        aria-hidden
        className={
          blocking
            ? 'mt-0.5 h-4 w-4 shrink-0 text-error'
            : 'mt-0.5 h-4 w-4 shrink-0 text-status-warning'
        }
        strokeWidth={2}
      />
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-[12.5px] font-medium text-main">
          {title}
        </div>
        <div className="text-[12px] text-secondary">{detail}</div>
      </div>
      {children}
    </div>
  )
}

export function ModelRetirementNotice({
  model,
  retirement,
  onChoose,
}: {
  model: string
  retirement: AnthropicRetirement
  onChoose: () => void
}) {
  return (
    <Notice
      blocking={retirement.retired}
      title={
        retirement.retired
          ? t('{model} was retired from the Anthropic API.', { model })
          : t('{model} stops working on the Anthropic API on {date}.', {
              model,
              date: retirementDate(retirement.at, locale),
            })
      }
      detail={
        retirement.retired
          ? t('Anthropic no longer accepts messages for it. Choose another model to send.')
          : t('After that, choose another model to keep sending. Your chats stay as they are.')
      }
    >
      <Button size="sm" variant="secondary" className="shrink-0" onClick={onChoose}>
        {t('Choose another model')}
      </Button>
    </Notice>
  )
}

/** A model that left the public lists. It may still answer, so sending never waits for this. */
export function RetiredModelNotice({
  model,
  detail,
  successor,
  disabled,
  onUse,
  onChoose,
  onKeep,
}: {
  model: string
  detail: string
  /** The suggested model's name, when the connection offers one. */
  successor?: string
  disabled?: boolean
  onUse: () => void
  onChoose?: () => void
  onKeep?: () => void
}) {
  return (
    <Notice
      blocking={false}
      title={t('{model} is no longer in the public model lists.', { model })}
      detail={detail}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {successor && (
          <Button size="sm" variant="secondary" disabled={disabled} onClick={onUse}>
            {t('Use {name}', { name: successor })}
          </Button>
        )}
        {onChoose && (
          <Button size="sm" variant={successor ? 'ghost' : 'secondary'} onClick={onChoose}>
            {t('Choose another model')}
          </Button>
        )}
        {onKeep && (
          <IconButton size="sm" label={t('Keep this model')} icon={<X />} onClick={onKeep} />
        )}
      </div>
    </Notice>
  )
}
