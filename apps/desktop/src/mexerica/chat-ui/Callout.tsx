import clsx from 'clsx'
import { AlertTriangle, CircleAlert, Info, Lightbulb, ShieldAlert } from 'lucide-react'

import { t } from '../../i18n'

import type { CalloutType } from './remarkCallouts'
import type { ReactNode } from 'react'

type CalloutStyle = {
  container: string
  header: string
  Icon: typeof Info
}

const CALLOUT_STYLES: Record<CalloutType, CalloutStyle> = {
  note: {
    container: 'border-data-1 bg-data-1/10',
    header: 'text-data-1',
    Icon: Info,
  },
  tip: {
    container: 'border-status-success bg-status-success/10',
    header: 'text-status-success',
    Icon: Lightbulb,
  },
  important: {
    container: 'border-action-primary bg-action-primary/10',
    header: 'text-action-primary',
    Icon: CircleAlert,
  },
  warning: {
    container: 'border-status-warning bg-status-warning/10',
    header: 'text-status-warning',
    Icon: AlertTriangle,
  },
  caution: {
    container: 'border-status-danger bg-status-danger/10',
    header: 'text-status-danger',
    Icon: ShieldAlert,
  },
}

function defaultCalloutLabel(type: CalloutType): string {
  switch (type) {
    case 'note':
      return t('Note')
    case 'tip':
      return t('Tip')
    case 'important':
      return t('Important')
    case 'warning':
      return t('Warning')
    case 'caution':
      return t('Caution')
  }
}

export function Callout({
  type,
  title,
  children,
}: {
  type: CalloutType
  title?: string
  children?: ReactNode
}) {
  const { container, header, Icon } = CALLOUT_STYLES[type]
  const trimmedTitle = title?.trim()
  const heading = trimmedTitle && trimmedTitle.length > 0 ? trimmedTitle : defaultCalloutLabel(type)

  return (
    <aside
      data-callout={type}
      aria-label={heading}
      className={clsx(
        'my-3 rounded-r-lg border-l-[3px] px-3.5 py-2.5 text-[13.5px] text-main',
        container,
      )}
    >
      <div
        className={clsx(
          'mb-1 flex items-center gap-1.5 text-[13px] font-semibold leading-snug',
          header,
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
        <span>{heading}</span>
      </div>
      {children && <div className="[&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>}
    </aside>
  )
}
