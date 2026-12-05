import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { isQueryCatalogCard } from './contract'
import { useCatalogServices, useStartCatalogConnection } from './use-catalog'

import type { CatalogAuthState, CatalogService } from './contract'

function authLabel(state: CatalogAuthState) {
  if (state === 'composio_managed') return t('Connects with sign-in')
  if (state === 'personal_key') return t('Connects with your key')

  return t('Needs setup')
}

export function ServiceLogo({ service }: { service: Pick<CatalogService, 'name' | 'logoUrl'> }) {
  const [failed, setFailed] = useState(false)

  return (
    <span className="flex h-9 w-9 flex-none items-center justify-center overflow-hidden rounded-lg border border-line-control/55 bg-surface text-[13px] font-medium text-secondary">
      {service.logoUrl && !failed ? (
        <img
          src={service.logoUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-5 w-5 object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        service.name.slice(0, 1).toUpperCase()
      )}
    </span>
  )
}

export function CatalogPicker({
  teamId,
  open,
  onClose,
}: {
  teamId: string
  open: boolean
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const [cursors, setCursors] = useState<string[]>([])
  const cursor = cursors.at(-1)
  const services = useCatalogServices(teamId, search.trim(), cursor)
  const start = useStartCatalogConnection(teamId)
  const page = services.data
  const visible = page?.items.filter((service) => !isQueryCatalogCard(service.slug))

  return (
    <Modal open={open} title={t('Add from the catalog')} onClose={onClose}>
      <div className="space-y-3 px-4 py-3">
        <InputGroup>
          <InputGroupInput
            aria-label={t('Search services')}
            placeholder={t('Search services')}
            maxLength={120}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setCursors([])
            }}
          />
        </InputGroup>
        <p className="text-[12px] text-secondary">
          {t(
            'You sign in on the service page; Mexerica never sees your password. New connections start with no Bot allowed.',
          )}
        </p>
        <div className="max-h-[360px] space-y-1 overflow-y-auto">
          {services.isPending && <p role="status">{t('Loading...')}</p>}
          {visible?.length === 0 && (
            <p className="text-[12.5px] text-tertiary">{t('No services match this search.')}</p>
          )}
          {visible?.map((service) => (
            <div key={service.slug} className="flex items-center gap-3 rounded-lg px-2 py-2">
              <ServiceLogo service={service} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-main">
                  {service.name}
                </span>
                <span className="block truncate text-[12px] text-secondary">
                  {authLabel(service.authState)}
                  {service.description && ` · ${service.description}`}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={service.authState !== 'composio_managed' || start.isPending}
                aria-label={t('Connect {name}', { name: service.name })}
                onClick={() => start.mutate({ toolkit: service.slug }, { onSuccess: onClose })}
              >
                {t('Connect')}
              </Button>
            </div>
          ))}
        </div>
        <div className="flex justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={cursors.length === 0}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            {t('Previous')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!page?.nextCursor}
            onClick={() => page?.nextCursor && setCursors([...cursors, page.nextCursor])}
          >
            {t('Next')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
