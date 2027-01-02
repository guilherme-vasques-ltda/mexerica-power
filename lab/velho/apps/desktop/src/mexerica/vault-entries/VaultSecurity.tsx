import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronDown, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { confirmedDevicesQuery } from '../../lib/query/vault'
import { vaultCard } from '../../views/settings/VaultDevices'
import { vaultPasswordQuery } from '../vault-password/query'

import type { VaultDevice } from '../../types/vault'
import type { ReactNode } from 'react'

/**
 * What keeps the Vault safe, after what people come for: its devices and its password. Folded
 * until opened, or until something in it waits for the person.
 */
export function VaultSecurity({
  userId,
  thisDeviceId,
  devices,
  children,
}: {
  userId: string
  thisDeviceId: string
  devices: VaultDevice[]
  children: ReactNode
}) {
  const [toggled, setToggled] = useState<boolean | null>(null)
  const [waited, setWaited] = useState(false)
  // Read even while folded: opening the Vault is also when devices that left are forgotten here.
  const confirmed = useQuery(confirmedDevicesQuery(userId))
  const password = useQuery(vaultPasswordQuery(userId))
  const waiting =
    devices.some(
      (device) =>
        device.state === 'pending' ||
        (confirmed.data && device.id !== thisDeviceId && !confirmed.data.includes(device.id)),
    ) || Boolean(password.data?.available && password.data.set && !password.data.unlockedHere)

  // Opened for what waits, it stays open once that is done; the person's own choice wins.
  if (waiting && !waited) setWaited(true)
  const open = toggled ?? waited

  return (
    <section className="mt-6">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setToggled(!open)}
        className={`${vaultCard} flex w-full items-center gap-3 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus`}
      >
        <ShieldCheck aria-hidden className="size-4 shrink-0 text-action-primary" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-main">
            {t('Devices and security')}
          </span>
          <span className="block text-[12px] text-tertiary">
            {waiting
              ? t('Something here needs you.')
              : t('Which devices open your Vault, and its password.')}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={clsx('size-4 shrink-0 text-tertiary', open && 'rotate-180')}
        />
      </button>
      {open && <div className="mt-4">{children}</div>}
    </section>
  )
}
