import clsx from 'clsx'
import { AlertTriangle } from 'lucide-react'

import { t } from '../../i18n'

import { usageMeter } from './contract'
import { size } from './labels'

import type { SpaceUsage, StorageQuota } from './contract'

/** The top bar: how full the person's space is, or only what the Bot takes without a limit. */
export function StorageUsageBar({
  quota,
  usage,
}: {
  quota: StorageQuota | null | undefined
  usage: SpaceUsage | undefined
}) {
  const meter = usageMeter(quota ?? null)

  if (quota?.limitBytes === 0)
    return (
      <p
        className="flex items-center gap-1.5 text-[13px] text-warning"
        data-testid="storage-usage"
        role="status"
      >
        <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} />
        {t('No space for files on this account. The Bot cannot keep new files.')}
      </p>
    )

  if (!meter || !quota || quota.limitBytes === null)
    return (
      <p className="text-[13px] text-main" data-testid="storage-usage">
        {usage ? t('Takes up {size}', { size: size(usage.bytes) }) : t('Loading…')}
      </p>
    )

  return (
    <div className="space-y-1.5" data-testid="storage-usage">
      <p className="text-[13px] text-main">
        {t('{percent}% used · {used} of {limit} · {free} free', {
          percent: meter.percent,
          used: size(quota.bytes),
          limit: size(quota.limitBytes),
          free: size(Math.max(0, quota.freeBytes ?? 0)),
        })}
      </p>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={meter.percent}
        aria-label={t('Space used')}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
      >
        <div
          className={clsx(
            'h-full rounded-full',
            meter.level === 'ok'
              ? 'bg-action-primary'
              : meter.level === 'near'
                ? 'bg-warning'
                : 'bg-error',
          )}
          style={{ width: `${meter.percent}%` }}
        />
      </div>
      {meter.level !== 'ok' && (
        <p className="flex items-center gap-1.5 text-[12px] text-warning" role="status">
          <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} />
          {meter.level === 'near'
            ? t('Almost out of space. Delete files or empty the trash to free some up.')
            : t('No space left. The Bot cannot keep new files until you free some up.')}
        </p>
      )}
    </div>
  )
}
