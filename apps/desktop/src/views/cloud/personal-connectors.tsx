// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CloudLogo } from '../../components/CloudLogo'
import { t } from '../../i18n'
import { CATALOG_GRID } from '../../mexerica/composio/catalog-card'
import { CatalogConnections } from '../../mexerica/composio/CatalogConnections'
import { canConnectGoogle } from '../../mexerica/google-direct-oauth'
import { isGoogle } from '../../types/personal-credentials'
import { credentialsFor } from '../settings/personalAccounts'
import { connectPersonalCredential, nameOf } from '../settings/personalCredentials'

import { CatalogConnector } from './CatalogConnector'
import { usePersonalCredentials } from './use-personal-credentials'

import type { AddIntegrationKey } from '../addIntegrationCatalog'
import type { PersonalConnector } from '../settings/personalCredentials'
import type { ReactNode } from 'react'

/**
 * The member's own accounts, listed beside the team's connectors so Connectors is the one place
 * to find every integration. Connect signs in to the account in place; a connected one, or a
 * Google one still waiting for the team's OAuth client, opens its service detail.
 */
export function PersonalConnectors({
  teamId,
  items,
  onOpenAccount,
  connectedOnly = false,
  hideHeading = false,
  tag,
}: {
  tag?: ReactNode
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
            const opensDetail =
              accounts.length > 0 || (isGoogle(provider) && !canConnectGoogle(googleClient))

            return (
              <CatalogConnector
                key={provider}
                item={{
                  key: provider as AddIntegrationKey,
                  name,
                  description: accounts.length ? t('Unavailable') : summary,
                  haystack: '',
                }}
                installed={[]}
                logo={<CloudLogo provider={provider} size={20} />}
                tag={tag ?? null}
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
                actionLabel={opensDetail ? t('Manage') : t('Connect')}
                onActivate={
                  opensDetail
                    ? () => onOpenAccount(provider)
                    : () => void connectPersonalCredential(provider, teamId)
                }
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
