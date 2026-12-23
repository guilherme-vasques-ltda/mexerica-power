import clsx from 'clsx'
import { CalendarDays, Contact, HeartPulse, ListChecks, MapPin, StickyNote } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { AccessChoice } from './AccessChoice'
import { openSystemSettings } from './state'

import type { DeviceAppAccess, DeviceAppId } from './contract'
import type { AppRow } from './model'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

const ICONS: Record<DeviceAppId, LucideIcon> = {
  calendar: CalendarDays,
  reminders: ListChecks,
  contacts: Contact,
  notes: StickyNote,
  location: MapPin,
  health: HeartPulse,
}

/** One app: its icon, what the Bot can do with it now, the choice, and only what blocks it. */
export function AppRowView({
  row,
  busy,
  onAccess,
  onAsk,
  children,
}: {
  row: AppRow
  busy: boolean
  onAccess: (access: DeviceAppAccess) => void
  onAsk: () => void
  children?: ReactNode
}) {
  const Icon = ICONS[row.app]

  return (
    <li className="flex items-start gap-3 py-3" data-testid={`device-app-${row.app}`}>
      <span
        aria-hidden="true"
        className={clsx(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
          row.available
            ? 'bg-state-selected text-action-primary'
            : 'bg-surface-sheet text-tertiary',
        )}
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-[14px] font-medium text-main">{row.label}</p>
          <AccessChoice
            value={row.access}
            choices={row.choices}
            disabled={busy}
            ariaLabel={t('What this Bot can do in {app}', { app: row.label })}
            onChange={onAccess}
          />
        </div>
        {row.status && (
          <p
            className={clsx(
              'mt-1 text-[12.5px] leading-snug',
              row.available ? 'text-success' : 'text-tertiary',
            )}
            aria-live="polite"
          >
            {row.status}
          </p>
        )}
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
