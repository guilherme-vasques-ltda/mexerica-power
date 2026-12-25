import clsx from 'clsx'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { authLabel, catalogServiceText } from './catalog-text'
import { isQueryCatalogCard, logoTone } from './contract'
import { SHOW_SETUP_SERVICES } from './setup-services'
import {
  useCatalogCapabilities,
  useCatalogServicePages,
  useStartCatalogConnection,
} from './use-catalog'
import { useRequestCatalogSetup } from './use-catalog-setup'
import { useStartTeamConnection } from './use-team-connections'

import type { CatalogService } from './contract'

/**
 * The service's logo from the server, on a quiet square until it arrives; its initial on the same
 * square when it has none or it fails. With `size` it is drawn bare at that size, for a frame that
 * already has a border.
 */
export function ServiceLogo({
  service,
  size,
  lazyImage,
}: {
  service: Pick<CatalogService, 'name' | 'logoUrl'>
  size?: number
  lazyImage?: boolean
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const logo = service.logoUrl && service.logoUrl !== failedUrl ? service.logoUrl : null

  return (
    <span
      data-logo={logo ? (loadedUrl === logo ? 'loaded' : 'loading') : 'initial'}
      className={clsx(
        'flex flex-none items-center justify-center overflow-hidden font-medium text-secondary',
        size ? 'rounded-md' : 'h-9 w-9 rounded-lg border border-line-control/55 text-[13px]',
        logo && loadedUrl === logo ? !size && 'bg-surface' : 'bg-state-hover',
      )}
      style={size ? { width: size, height: size, fontSize: Math.round(size * 0.6) } : undefined}
    >
      {logo ? (
        <img
          src={logo}
          alt=""
          referrerPolicy="no-referrer"
          loading={lazyImage ? 'lazy' : undefined}
          decoding={lazyImage ? 'async' : undefined}
          className={clsx(
            'object-contain transition-opacity duration-150',
            size ? 'h-full w-full' : 'h-5 w-5',
            loadedUrl === logo ? 'opacity-100' : 'opacity-0',
            logoTone(logo) === 'dark' && 'dark:rounded-[3px] dark:bg-white dark:p-px',
            logoTone(logo) === 'light' &&
              'rounded-[3px] bg-black p-px dark:rounded-none dark:bg-transparent dark:p-0',
          )}
          onLoad={() => setLoadedUrl(logo)}
          onError={() => setFailedUrl(logo)}
        />
      ) : (
        <span aria-hidden>{service.name.slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  )
}

export function CatalogPicker({
  teamId,
  open,
  onClose,
  space,
}: {
  teamId: string
  open: boolean
  onClose: () => void
  /** An administrator's team connection: services signed in on their page only. */
  space?: 'team'
}) {
  const [search, setSearch] = useState('')
  const services = useCatalogServicePages(teamId, search.trim())
  const start = useStartCatalogConnection(teamId)
  const requestSetup = useRequestCatalogSetup(teamId)
  const startTeam = useStartTeamConnection(teamId)
  const caps = useCatalogCapabilities(teamId)
  const genericKeys = !space && caps?.genericKeys === true
  const visible = services.data?.pages
    .flatMap((page) => page.items)
    .filter(
      (service) =>
        !isQueryCatalogCard(service.slug) &&
        (SHOW_SETUP_SERVICES || service.authState !== 'needs_setup'),
    )
  const needsPreparation = visible?.some((service) => service.authState !== 'composio_managed')
  const hasKeyService = visible?.some((service) => service.authState === 'personal_key')

  return (
    <Modal
      open={open}
      title={space ? t('Connect for the team') : t('Add from the catalog')}
      onClose={onClose}
    >
      <div className="space-y-3 px-4 py-3">
        <InputGroup>
          <InputGroupInput
            aria-label={t('Search services')}
            placeholder={t('Search services')}
            maxLength={120}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        <p className="text-[12px] text-secondary">
          {space
            ? t(
                'You sign in on the service page with the team’s account. New team connections start with no member allowed.',
              )
            : t(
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
                  {catalogServiceText(service) || authLabel(service.authState)}
                </span>
              </span>
              {genericKeys && service.authState === 'needs_setup' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={service.setupRequested === true || requestSetup.isPending}
                  aria-label={t('Request setup for {name}', { name: service.name })}
                  onClick={() => requestSetup.mutate({ toolkit: service.slug, name: service.name })}
                >
                  {service.setupRequested ? t('Setup requested') : t('Request setup')}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={
                    !(
                      service.authState === 'composio_managed' ||
                      (genericKeys && service.authState === 'personal_key')
                    ) ||
                    start.isPending ||
                    startTeam.isPending
                  }
                  aria-label={t('Connect {name}', { name: service.name })}
                  onClick={() =>
                    space
                      ? startTeam.mutate({ toolkit: service.slug }, { onSuccess: onClose })
                      : start.mutate(
                          {
                            toolkit: service.slug,
                            ...(service.authState === 'personal_key' ? { key: true as const } : {}),
                          },
                          { onSuccess: onClose },
                        )
                  }
                >
                  {t('Connect')}
                </Button>
              )}
            </div>
          ))}
        </div>
        {genericKeys ? (
          <>
            {hasKeyService && (
              <p className="text-[12px] text-secondary">
                {t(
                  'Services that use your own key ask for it on the service page. Mexerica never sees it.',
                )}
              </p>
            )}
            {visible?.some((service) => service.authState === 'needs_setup') && (
              <p className="text-[12px] text-secondary">
                {t(
                  'Ask for setup on services that need it. Whoever runs this server prepares each one once, for everyone.',
                )}
              </p>
            )}
          </>
        ) : (
          needsPreparation && (
            <p className="text-[12px] text-secondary">
              {t(
                'Services that need your own key or a one-time setup by whoever runs this server cannot be connected yet.',
              )}
            </p>
          )
        )}
        {services.hasNextPage && (
          <div className="flex justify-center">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={services.isFetchingNextPage}
              onClick={() =>
                void services.fetchNextPage().then(({ error }) => {
                  if (error) toast.apiError(t('Could not load more services'), error)
                })
              }
            >
              {t('Show more')}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
