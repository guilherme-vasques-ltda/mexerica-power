import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { Check, Laptop, Smartphone } from 'lucide-react'

import { t } from '../../i18n'

import { deviceName } from './computers'
import { appList } from './model'

import type { Computer } from './computers'
import type { AccountDevice } from './contract'

function connection(online: boolean | undefined) {
  return online === undefined ? '' : online ? t('Online') : t('Offline')
}

/** The person's computers, one of them chosen: a name they know, and whether it is connected. */
export function ComputerList({
  computers,
  value,
  loading,
  onChange,
}: {
  computers: readonly Computer[]
  value: string
  /** Whether the other computers are still to come. */
  loading: boolean
  onChange: (key: string) => void
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next: string) => onChange(next)}
      aria-label={t('Choose a computer')}
      className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2"
    >
      {computers.map((computer) => {
        const line = [connection(computer.online), computer.noApps && t('No compatible apps.')]

        return (
          <Radio.Root
            key={computer.key}
            value={computer.key}
            className={clsx(
              'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-focus',
              computer.key === value
                ? 'border-action-primary bg-state-selected'
                : 'border-line-control hover:bg-state-hover',
            )}
          >
            <Laptop aria-hidden="true" className="h-4 w-4 shrink-0 text-secondary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-main">
                <bdi>{computer.name}</bdi>
              </span>
              <span className="block text-[12px] leading-snug text-secondary">
                {line.filter(Boolean).join(' · ')}
              </span>
            </span>
            {computer.key === value && (
              <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-action-primary" />
            )}
          </Radio.Root>
        )
      })}
      {loading && (
        <div role="status" className="min-h-14 animate-pulse rounded-lg bg-surface-muted">
          <span className="sr-only">{t('Loading…')}</span>
        </div>
      )}
    </RadioGroup>
  )
}

function connects(apps: AccountDevice['apps']) {
  if (!apps) return t('Could not verify compatible apps.')

  return apps.length ? t('Can connect: {apps}', { apps: appList(apps) }) : t('No compatible apps.')
}

/** The person's phones, to see only: a phone's access is chosen on the phone itself. */
export function PhoneList({ phones }: { phones: readonly AccountDevice[] }) {
  return (
    <section className="space-y-2">
      <h2 className="text-[14px] font-semibold text-main">{t('Phones')}</h2>
      <p className="text-[12.5px] leading-snug">
        {t('To choose the access on a phone, open Mexerica on it.')}
      </p>
      <ul className="divide-y divide-line-control border-y border-line-control">
        {phones.map((phone) => (
          <li key={phone.deviceId} className="flex items-center gap-2.5 py-2.5">
            <Smartphone aria-hidden="true" className="h-4 w-4 shrink-0 text-secondary" />
            <span className="min-w-0 flex-1">
              <span className="block break-words font-medium text-main">
                <bdi>{deviceName(phone).name}</bdi>
              </span>
              <span className="block text-[12.5px]">{connects(phone.apps)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
