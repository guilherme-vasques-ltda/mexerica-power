// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CloudLogo } from '../../components/CloudLogo'
import { t } from '../../i18n'
import { personalSource } from '../../mexerica/composio/card-source'
import { CATALOG_GRID } from '../../mexerica/composio/catalog-card'
import { CatalogConnections } from '../../mexerica/composio/CatalogConnections'
import { credentialsFor } from '../settings/personalAccounts'
import { nameOf } from '../settings/personalCredentials'

import { CatalogConnector } from './CatalogConnector'
import { usePersonalCredentials } from './use-personal-credentials'

import type { AddIntegrationKey } from '../addIntegrationCatalog'
import type { PersonalConnector } from '../settings/personalCredentials'

/**
 * The member's own accounts, listed beside the team's connectors so Connectors is the one place
 * to find every integration. A click opens the service's page, where the account is connected.
 */
export function PersonalConnectors({
  teamId,
  items,
  onOpenAccount,
  connectedOnly = false,
  hideHeading = false,
}: {
  teamId: string
  items: PersonalConnector[]
  onOpenAccount: (provider: PersonalConnector['provider']) => void
  connectedOnly?: boolean
  hideHeading?: boolean
}) {
  const { credentials, googleClient } = usePersonalCredentials(teamId)

  return (
    <section>
      {!hideHeading && (
        <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-line-control/55 pb-2.5">
          <h2 className="text-[13px] font-medium text-main">{t('Personal')}</h2>
          <span className="truncate text-[12px] text-tertiary">
            {t('Connect your own accounts so your Bots and tasks act as you.')}
          </span>
        </div>
      )}
      <div className={CATALOG_GRID}>
        {items
          .filter(
            ({ provider }) =>
              !connectedOnly || credentialsFor(credentials, provider, teamId).length > 0,
          )
          .map(({ provider, summary }) => {
            const name = nameOf(provider)
            const accounts = credentialsFor(credentials, provider, teamId)
            const active = accounts.filter(({ available }) => available !== false)

            return (
              <CatalogConnector
                key={provider}
                item={{
                  key: provider as AddIntegrationKey,
                  name,
                  description: summary,
                  haystack: '',
                }}
                note={accounts.length ? t('Unavailable') : undefined}
                installed={[]}
                logo={<CloudLogo provider={provider} size={20} />}
                source={personalSource(provider, googleClient)}
                connectedSummary={
                  active.length > 0
                    ? {
                        text: `${t('Only me')} · ${t('Connected as {login}', {
                          login: active.map(({ login }) => login).join(', '),
                        })}`,
                        attention: false,
                      }
                    : null
                }
                onActivate={() => onOpenAccount(provider)}
                onAdd={() => {}}
                onOpen={() => {}}
              />
            )
          })}
      </div>
      {connectedOnly && <CatalogConnections teamId={teamId} />}
    </section>
  )
}
