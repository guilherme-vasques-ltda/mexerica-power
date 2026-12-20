import clsx from 'clsx'
import { X } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { StatusDot } from '../../../components/ui/status-dot'
import { t } from '../../../i18n'

import { DirectorLines } from './DirectorLines'

import type { BriefItem } from '../types'

/** The brief's "Director summary": what the last wake decided for up to five Tasks. */
export function DirectorBriefCard({
  item,
  lines,
  pending,
  onOpenSession,
  onDismiss,
}: {
  item: BriefItem
  lines: NonNullable<BriefItem['director']>['lines']
  pending: boolean
  onOpenSession: (sessionId: string) => void
  onDismiss: () => void
}) {
  return (
    <li
      aria-label={t('Director summary')}
      className={clsx(
        'flex items-start gap-2 rounded-md border border-line-control/60 px-2 py-1.5',
        item.urgent && 'bg-status-attention/10',
      )}
    >
      {item.urgent && <StatusDot tone="warning" label={t('Urgent')} className="mt-1.5" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-[12.5px]">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-tertiary">
          {t('Director summary')}
        </p>
        {item.title && <p className="font-medium text-primary">{item.title}</p>}
        {item.detail && <p className="text-secondary">{item.detail}</p>}
        {lines.length > 0 ? (
          <DirectorLines lines={lines.slice(0, 5)} onOpenSession={onOpenSession} />
        ) : (
          <p className="text-secondary">{t('No task needed anything this time.')}</p>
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
