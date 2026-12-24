import { ChevronRight, Smartphone } from 'lucide-react'

import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { DEVICE_APPS_SECTION } from './settings-nav'
import { useDeviceAppsCapabilities } from './state'

/** Opens the one Device apps screen from the list of connectors; none on a server without it. */
export function DeviceAppsShortcut({ onOpen }: { onOpen: () => void }) {
  const capabilities = useDeviceAppsCapabilities()

  if (!capabilities.data?.apps.length) return null

  return (
    <button
      type="button"
      onClick={() => {
        onOpen()
        requestSettingsSection(DEVICE_APPS_SECTION)
      }}
      className="flex w-full items-center gap-3 rounded-lg border border-line-control bg-surface-sunken p-3 text-left transition-colors hover:bg-surface-hover"
    >
      <Smartphone aria-hidden="true" className="h-5 w-5 shrink-0 text-secondary" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-main">{t('Device apps')}</span>
        <span className="block text-[11.5px] leading-snug text-tertiary">
          {t(
            'Choose which of your Bots can use the apps on each of your computers. It works only in your private chat with the Bot.',
          )}
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="h-4 w-4 shrink-0 text-tertiary rtl:-scale-x-100"
      />
    </button>
  )
}
