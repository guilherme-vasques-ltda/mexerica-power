import clsx from 'clsx'
import { CalendarDays, Contact, ListChecks, MapPin, StickyNote } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { holdersText } from './app-rows'
import { openSystemSettings } from './state'

import type { AppRow } from './app-rows'
import type { DeviceAppId } from './contract'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

const ICONS: Record<DeviceAppId, LucideIcon> = {
  calendar: CalendarDays,
  reminders: ListChecks,
  contacts: Contact,
  notes: StickyNote,
  location: MapPin,
}

/** One app of a computer: who has access to it, the way to change that, and what blocks it. */
export function AppRowView({
  row,
  busy,
  onChoose,
  onAsk,
  children,
}: {
  row: AppRow
  busy: boolean
  /** Opens the choice of Bots; absent without a Bot to choose. */
  onChoose?: () => void
  onAsk: () => void
  children?: ReactNode
}) {
  const nameId = useId()
  const buttonId = useId()
  const Icon = ICONS[row.app]
  const removeOnly = row.levels.length === 1

  return (
    <li className="flex items-start gap-3 py-3" data-testid={`device-app-${row.app}`}>
      <span
        aria-hidden="true"
        className={clsx(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
          row.holders.length > 0 && !row.block && !removeOnly
            ? 'bg-state-selected text-action-primary'
            : 'bg-surface-sheet text-tertiary',
        )}
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-48">
            <h4 id={nameId} className="text-[14px] font-medium text-main">
              {row.label}
            </h4>
            <p className="mt-0.5 break-words text-[12.5px] leading-snug text-secondary">
              {holdersText(row.holders)}
            </p>
          </div>
          {onChoose && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              id={buttonId}
              aria-labelledby={`${buttonId} ${nameId}`}
              onClick={onChoose}
            >
              {removeOnly ? t('Remove access') : t('Choose Bots')}
            </Button>
          )}
        </div>
        {row.block && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-control bg-surface-sheet px-3 py-2">
            <p className="min-w-0 flex-1 text-[12px] leading-snug text-secondary">
              {row.block.text}
            </p>
            {row.block.action === 'ask' && (
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onAsk}>
                {t('Allow in macOS')}
              </Button>
            )}
            {row.block.action === 'settings' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => openSystemSettings(row.app)}
              >
                {t('Open macOS settings')}
              </Button>
            )}
          </div>
        )}
        {children}
      </div>
    </li>
  )
}
