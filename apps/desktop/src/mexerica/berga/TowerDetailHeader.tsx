import { ArrowLeft, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { StatusIcon } from './StatusIcon'

import type { ReactNode } from 'react'

/** The top of a detail pane: badge, meta and close, then the full-width title, then the actions. */
export function DetailHeader({
  status,
  label,
  title,
  meta,
  actions,
  onClose,
}: {
  status: string
  label: string
  title: string
  meta: string
  actions?: ReactNode
  onClose: () => void
}) {
  return (
    <header data-tower-detail-header="" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <IconButton
          label={t('Back to the list')}
          icon={<ArrowLeft aria-hidden />}
          onClick={onClose}
          className="@[56rem]:hidden"
        />
        <div
          data-tower-detail-meta=""
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1"
        >
          <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-primary">
            <StatusIcon status={status} />
            {label}
          </span>
          {meta && <span className="text-[12.5px] text-secondary">{meta}</span>}
        </div>
        <IconButton
          label={t('Close details')}
          icon={<X aria-hidden />}
          onClick={onClose}
          className="hidden @[56rem]:inline-flex"
        />
      </div>
      <h2
        id="berga-detail-title"
        data-tower-detail-title=""
        className="text-[22px] font-semibold leading-tight tracking-tight text-primary"
      >
        {title || t('Untitled')}
      </h2>
      <div data-tower-detail-actions="" className="flex flex-wrap items-center gap-2">
        {actions}
      </div>
    </header>
  )
}
