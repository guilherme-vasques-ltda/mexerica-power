import { t } from '../../i18n'

import { providerNames } from './model'
import { PluginGroup, PluginMark, PluginTile } from './PluginTile'
import { ProviderMark } from './ProviderMark'

import type { Destination, Provider } from './contract'

/** The services of one tab: those still to connect first, then each connection. */
export function ServiceTiles({
  destinations,
  providers,
  catalog,
  onConnect,
  onManage,
}: {
  destinations: Destination[]
  providers: Provider[]
  /** In the whole catalog a connection is marked, and opens the same management. */
  catalog: boolean
  onConnect: (provider: Provider) => void
  onManage: (id: string) => void
}) {
  if (!destinations.length && !providers.length) return null
  const bound = (grants: Destination['grants']) => Object.keys(grants).length

  return (
    <PluginGroup title={t('Services')}>
      {providers.map((provider) => (
        <PluginTile
          key={provider}
          logo={<ProviderMark provider={provider} decorative />}
          name={providerNames[provider]}
          description={t('Bots hand code tasks to this service.')}
          meta={t('Service')}
          action={
            <button className="plugin-button primary" onClick={() => onConnect(provider)}>
              {t('Connect')}
            </button>
          }
          onOpen={() => onConnect(provider)}
        />
      ))}
      {destinations.map((item) => (
        <PluginTile
          key={item.id}
          logo={<ProviderMark provider={item.target.provider} decorative />}
          name={providerNames[item.target.provider]}
          description={item.name}
          meta={
            bound(item.grants) === 1
              ? t('1 Bot with access')
              : t('{count} Bots with access', { count: bound(item.grants) })
          }
          action={
            catalog ? (
              <PluginMark label={t('Connected')} onClick={() => onManage(item.id)} />
            ) : (
              <button className="plugin-button" onClick={() => onManage(item.id)}>
                {t('Manage')}
              </button>
            )
          }
          onOpen={() => onManage(item.id)}
        />
      ))}
    </PluginGroup>
  )
}
