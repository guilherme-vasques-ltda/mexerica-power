import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { destinationsTitle, releaseTargets, sharedLine } from './destinations'
import { useDeviceDestinations, useReleaseDestination } from './state'

import type { DeviceDestinationApp } from './contract'

/**
 * The calendars or lists on this Mac a Bot may write to, checked by the person. Nothing shows
 * until macOS gave full access, and reading them never raises its prompt.
 */
export function DestinationList({ app }: { app: DeviceDestinationApp }) {
  const list = useDeviceDestinations(app)
  const release = useReleaseDestination(app)
  const items = list.data?.items ?? []

  if (items.length === 0) return null

  return (
    <div className="py-2.5" data-testid={`device-destinations-${app}`}>
      <p className="text-[12.5px] font-medium text-main">{destinationsTitle(app)}</p>
      <ul className="mt-1">
        {items.map((item) => {
          const line = sharedLine(app, item)

          return (
            <li key={item.id} className="py-1">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-[12.5px] text-secondary">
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
              {line && <p className="pl-6 text-[11.5px] leading-snug text-tertiary">{line}</p>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
