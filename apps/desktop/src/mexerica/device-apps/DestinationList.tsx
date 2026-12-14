import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight, Info } from 'lucide-react'
import { useState } from 'react'

import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { destinationsTitle, releaseTargets, sharedNote } from './destinations'
import { useDeviceDestinations, useReleaseDestination } from './state'

import type { DeviceDestinationApp } from './contract'

/**
 * The calendars, lists or folders on this Mac that every Bot may write to, checked by the person
 * and kept closed until asked for. Nothing shows until macOS gave full access, and reading the
 * list never raises its prompt.
 */
export function DestinationList({
  app,
  bot,
  canWrite,
}: {
  app: DeviceDestinationApp
  bot: string
  canWrite: boolean
}) {
  const [open, setOpen] = useState(false)
  const list = useDeviceDestinations(app)
  const release = useReleaseDestination(app)
  const items = list.data?.items ?? []
  const shared = sharedNote(app, items)

  if (items.length === 0) return null

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      className="mt-2"
      data-testid={`device-destinations-${app}`}
    >
      <Collapsible.Trigger className="flex w-full items-center gap-1.5 rounded-md py-1 text-left text-[12.5px] text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus">
        <ChevronRight
          aria-hidden="true"
          className={
            open
              ? 'h-3.5 w-3.5 shrink-0 rotate-90 transition-transform'
              : 'h-3.5 w-3.5 shrink-0 transition-transform'
          }
        />
        <span className="min-w-0 truncate">{destinationsTitle(app)}</span>
        <span className="shrink-0 text-tertiary">
          {t('{count} of {total}', {
            count: items.filter((item) => item.released).length,
            total: items.length,
          })}
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="pl-5">
        <p className="mt-1 text-[12px] leading-snug text-tertiary">
          {canWrite
            ? t(
                'Shared setting, not only for {bot}. Only Bots set to View and create can write here.',
                {
                  bot,
                },
              )
            : t(
                'Checking one here does not give {bot} access. Choose View and create above first.',
                {
                  bot,
                },
              )}
        </p>
        {shared && (
          <p className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-snug text-secondary">
            <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {shared}
          </p>
        )}
        <ul className="mt-2 max-h-56 overflow-y-auto rounded-md border border-line-control bg-surface-sheet px-3 py-1.5">
          {items.map((item) => (
            <li key={item.id} className="py-1">
              <label className="flex w-fit max-w-full cursor-pointer items-center gap-2 text-[12.5px] text-secondary">
                <Checkbox
                  checked={item.released}
                  disabled={release.isPending}
                  onCheckedChange={(on) =>
                    release.mutate({ targets: releaseTargets(item, on), on })
                  }
                />
                <span className="min-w-0 truncate">{item.title}</span>
                {item.isDefault && (
                  <span className="text-[11px] text-tertiary">{t('Default')}</span>
                )}
              </label>
            </li>
          ))}
        </ul>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
