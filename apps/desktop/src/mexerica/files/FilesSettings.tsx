import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'

import { serviceHelp } from './connect-help'
import { ConnectStoragePage } from './ConnectStorage'
import { ServiceLogo } from './ServicePicker'
import { StoragePlace } from './StoragePlace'
import { StorageUsageBar } from './StorageUsageBar'
import { useStorageCapabilities, useStorageQuotaQuery } from './use-bot-files'
import { useConnectPage } from './use-storage-place'

function MexericaUsage() {
  const quota = useStorageQuotaQuery(true)

  return (
    <section className="space-y-2 rounded-lg bg-surface-raised p-4">
      <h2 className="text-[15px] font-semibold text-main">{t('Space in Mexerica storage')}</h2>
      {quota.isPending ? (
        <p className="text-[13px] text-secondary">{t('Loading…')}</p>
      ) : quota.isError || !quota.data ? (
        <LoadFailed
          message={t('Could not measure your storage use.')}
          onRetry={() => void quota.refetch()}
        />
      ) : (
        <StorageUsageBar quota={quota.data} usage={undefined} account />
      )}
      <p className="text-[13px] text-secondary">
        {t('Files in your own storage do not count here.')}
      </p>
    </section>
  )
}

function StorageOptions({
  teamId,
  onOpen,
  focusOnReturn,
}: {
  teamId: string
  onOpen: () => void
  focusOnReturn: React.RefCallback<HTMLButtonElement>
}) {
  const page = useConnectPage(teamId)
  const connection = page.data?.connection
  const live = connection && connection.state !== 'retired' ? connection : null
  const services = page.data?.services ?? []

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-[15px] font-semibold text-main">{t('Your own storage')}</h2>
        <p className="max-w-prose text-[13px] text-secondary">
          {t('A bucket is a space for files in your account with a storage service.')}
        </p>
      </div>
      {page.isPending && <p className="text-[13px] text-secondary">{t('Loading…')}</p>}
      {page.isSuccess && (
        <>
          {!live && <p className="text-[13px] text-secondary">{t('Not connected')}</p>}
          {services.length > 0 ? (
            <ul
              role="list"
              className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2"
            >
              {services.map((service) => (
                <li
                  key={service.id}
                  className="flex items-start gap-3 rounded-lg bg-surface-raised p-3"
                >
                  <ServiceLogo id={service.id} />
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] font-medium text-main">
                      {service.label}
                      {service.testing && (
                        <span className="text-[12px] text-secondary">{t('Being tested')}</span>
                      )}
                      {live?.service === service.id && live.state === 'ok' && (
                        <span className="text-[12px] text-success">{t('Connected')}</span>
                      )}
                    </p>
                    <p className="text-[13px] text-secondary">{serviceHelp(service.id).blurb}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-secondary">{t('No storage services are available.')}</p>
          )}
          {(live || services.length > 0) && (
            <Button ref={focusOnReturn} size="sm" onClick={onOpen}>
              {live ? t('Manage storage connection') : t('Connect my storage')}
            </Button>
          )}
        </>
      )}
    </section>
  )
}

export function FilesSettings({
  teamId,
  startConnecting = false,
}: {
  teamId: string
  startConnecting?: boolean
}) {
  const capabilities = useStorageCapabilities()
  const [connecting, setConnecting] = useState(startConnecting)
  const returning = useRef(false)

  if (connecting && capabilities.move)
    return (
      <ConnectStoragePage
        teamId={teamId}
        onBack={() => {
          returning.current = true
          setConnecting(false)
        }}
        focusBack
      />
    )

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t('Files and storage')}
        description={t('How much space your files take and where new ones go.')}
      />
      {capabilities.quota && <MexericaUsage />}
      {capabilities.move && (
        <>
          <StoragePlace teamId={teamId} />
          <StorageOptions
            teamId={teamId}
            onOpen={() => setConnecting(true)}
            focusOnReturn={(button) => {
              if (button && returning.current) {
                button.focus()
                returning.current = false
              }
            }}
          />
        </>
      )}
    </div>
  )
}
