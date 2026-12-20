import { ArrowLeft, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { StatusIcon } from './StatusIcon'

import type { ReactNode } from 'react'

/** The top of a detail pane: state, meta and actions on one band, with the title below. */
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
    <header
      data-tower-detail-header=""
      className="flex flex-col gap-4 @[56rem]:flex-row @[56rem]:items-start @[56rem]:justify-between"
    >
      <div className="flex min-w-0 flex-1 items-start gap-1">
        <IconButton
          label={t('Back to the list')}
          icon={<ArrowLeft aria-hidden />}
          onClick={onClose}
          className="@[56rem]:hidden"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-primary">
              <StatusIcon status={status} />
              {label}
            </span>
            {meta && <span className="text-[12.5px] text-secondary">{meta}</span>}
          </div>
          <h2
            id="berga-detail-title"
            className="mt-2 text-[22px] font-semibold leading-tight tracking-tight text-primary"
          >
            {title || t('Untitled')}
          </h2>
        </div>
      </div>
      <div data-tower-detail-actions="" className="flex shrink-0 flex-wrap items-center gap-2">
        {actions}
        <IconButton
          label={t('Close details')}
          icon={<X aria-hidden />}
          onClick={onClose}
          className="hidden @[56rem]:inline-flex"
        />
      </div>
    </header>
  )
}
