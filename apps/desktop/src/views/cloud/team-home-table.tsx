// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useMemo, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { usePersonalCredentialsQuery } from '../../lib/query/account'
import { cardSource, fromOrigin, personalSource } from '../../mexerica/composio/card-source'
import * as Plugins from '../../mexerica/composio/catalog-grid'
import { catalogSearch } from '../../mexerica/composio/catalog-search'
import { ConnectorsPageFrame } from '../../mexerica/connectors/host'
import { NativeConnectorPage } from '../../mexerica/connectors/NativeConnectorPage'
import { useTeamConnectors } from '../../mexerica/connectors/team-resources'
import { McpCardLogo, useMcpIcons, withCustomMcpCards } from '../../mexerica/custom-mcp-grid'
import { LinearConnectorDetail } from '../../mexerica/linear/LinearConnectorDetail'
import { useGridCatalog } from '../../mexerica/use-connector-catalog'
import { PERSONAL_CATEGORY, credentialsFor } from '../settings/personalAccounts'
import { nameOf } from '../settings/personalCredentials'

import { CatalogConnector } from './CatalogConnector'
import { summarizeConnection } from './connection-summary'
import { ConnectorGroups } from './connector-groups'
import { connectionOwnership } from './connector-ownership'
import { ConnectorSearch } from './connector-search'
import { searchTerms, withVisibleConnectors } from './connector-suggestions'
import { PersonalConnectors } from './personal-connectors'
import { InstalledList } from './team-home-installed'

import type { PersonalCredentialProvider, GithubInstallation } from '../../types'
import type { AddIntegrationKey } from '../addIntegrationCatalog'
import type { IntegrationPlatformRow } from './team-home-bind'

export function IntegrationCatalog({
  teamId,
  rows,
  visibleRows,
  githubInstallations,
  loading,
  filter,
  onFilterChange,
  onAdd,
  onOpen,
  onOpenSettingsSection,
}: {
  teamId: string
  rows: IntegrationPlatformRow[]
  visibleRows: IntegrationPlatformRow[]
  githubInstallations: GithubInstallation[]
  loading: boolean
  filter: string
  onFilterChange: (filter: string) => void
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
  onOpenSettingsSection: (section: string) => void
}) {
  const [catalogTab, setCatalogTab] = useState<'mine' | 'shared' | 'browse'>('browse')
  const installedKeys = useMemo(() => new Set<string>(rows.map((row) => row.provider)), [rows])
  const catalog = useGridCatalog(installedKeys, teamId)
  const terms = useMemo(() => searchTerms(filter), [filter])
  const plugins = Plugins.useCatalogGrid({ teamId, filter, catalog, rows, loading })

  const [personalProvider, setPersonalProvider] = useState<PersonalCredentialProvider | null>(null)
  const credentialsQuery = usePersonalCredentialsQuery()
  const { personal, searchable } = catalogSearch(
    catalog,
    terms,
    rows,
    plugins.accountNames,
    credentialsQuery.data ?? null,
    teamId,
  )
  const allCategories = plugins.categories(withVisibleConnectors(searchable, terms, personal))
  const teamQuery = useQuery({
    queryKey: ['personal-connectors-team', teamId],
    queryFn: async () => {
      const teams = await api.atlasListTeams()
      const team = teams.find((item) => item.id === teamId)

      if (!team) throw new Error('Team is unavailable')

      return team
    },
    enabled: personalProvider !== null,
  })
  const sharing = useTeamConnectors(teamId).data?.sharing
  const mcpIcons = useMcpIcons(useTeamRole(teamId) === 'ADMINISTRATOR' ? teamId : undefined) ?? null
  const setHeader = Plugins.useConnectorPageHeader(plugins)
  const framed = useContext(ConnectorsPageFrame) && catalogTab === 'browse'

  useEffect(() => {
    setHeader?.({
      title: personalProvider
        ? nameOf(personalProvider)
        : catalogTab === 'browse'
          ? t('Connectors')
          : t('Manage connections'),
      back: personalProvider
        ? () => setPersonalProvider(null)
        : catalogTab !== 'browse'
          ? () => setCatalogTab('browse')
          : undefined,
      manage:
        !personalProvider && catalogTab === 'browse' ? () => setCatalogTab('mine') : undefined,
    })

    return () => setHeader?.(null)
  }, [setHeader, catalogTab, personalProvider])

  const search = (
    <ConnectorSearch
      catalog={searchable.map((category) => ({
        ...category,
        items: category.items.filter(({ key }) => fromOrigin(cardSource(key, []), plugins.origin)),
      }))}
      filter={filter}
      onFilterChange={onFilterChange}
      installed={installedKeys}
      personal={personal.filter(
        ({ provider }) =>
          provider in PERSONAL_CATEGORY &&
          fromOrigin(personalSource(provider, plugins.googleClient), plugins.origin),
      )}
      {...plugins.searchProps(setPersonalProvider)}
      onPick={(item) => {
        const own = item.key === 'github' || item.key === 'linear' ? item.key : null

        plugins.activate(item, own, setPersonalProvider)()
      }}
    />
  )

  if (plugins.native) {
    const { native } = plugins

    return (
      <NativeConnectorPage
        item={native}
        rows={rows.filter((row) => row.provider === native.key)}
        sharing={sharing}
        onAdd={() => onAdd(native.key)}
        onOpen={onOpen}
      />
    )
  }
  if (Plugins.connectorPage(plugins)) return <Plugins.ConnectorDetailPage grid={plugins} />
  if (personalProvider)
    return (
      <LinearConnectorDetail
        team={teamQuery.data}
        personalProvider={personalProvider}
        rows={rows}
        sharing={sharing}
        onOpen={onOpen}
        onAdd={onAdd}
        onOpenSettingsSection={onOpenSettingsSection}
        error={teamQuery.isError}
        retry={() => teamQuery.refetch()}
      />
    )

  return (
    <div className="connector-quiet-focus flex-1">
      <div className="@container w-full px-6 pb-8 pt-2 selectable">
        {!framed && (
          <header className="mb-4">
            <h1 className="text-[24px] font-medium tracking-tight text-main">
              {catalogTab === 'browse' ? t('Connectors') : t('Manage connections')}
            </h1>
            <p className="mb-5 mt-1.5 text-[13.5px] text-secondary empty:hidden">
              {t('Connect Nuphos to your code, data, cloud, and everyday tools.')}
            </p>
            {catalogTab !== 'browse' && search}
            {catalogTab !== 'browse' && (
              <div className="mt-5 flex gap-2">
                {(['mine', 'shared'] as const).map((tab) => (
                  <Button
                    key={tab}
                    variant={catalogTab === tab ? 'secondary' : 'ghost'}
                    aria-pressed={catalogTab === tab}
                    onClick={() => setCatalogTab(tab)}
                  >
                    {tab === 'mine' && t('My connections')}
                    {tab === 'shared' && t('Shared with the team')}
                  </Button>
                ))}
              </div>
            )}
          </header>
        )}
        {catalogTab === 'mine' && (
          <PersonalConnectors
            teamId={teamId}
            items={personal}
            onOpenAccount={setPersonalProvider}
            connectedOnly
            hideHeading
          />
        )}
        {catalogTab !== 'browse' && (
          <ConnectorGroups
            rows={visibleRows.filter(
              (row) =>
                catalogTab !== 'mine' ||
                !(
                  (row.provider === 'github' || row.provider === 'linear') &&
                  credentialsFor(credentialsQuery.data ?? null, row.provider, teamId).length > 0
                ),
            )}
            sharing={sharing}
            onOpen={onOpen}
            mode={catalogTab}
          />
        )}
        {loading && catalogTab !== 'browse' && (
          <InstalledList loading rows={[]} filter={filter} onOpen={onOpen} />
        )}

        {catalogTab === 'browse' && (
          <Plugins.ConnectorBrowse
            search={search}
            onClear={() => onFilterChange('')}
            grid={plugins}
            sections={allCategories.map((category) => ({
              id: category.id,
              title: category.title,
              cards: [
                ...withCustomMcpCards(category.items, rows, mcpIcons).map((item) => {
                  const installed = item.card?.rows ?? rows.filter((r) => r.provider === item.key)
                  const personalProvider =
                    item.key === 'github' || item.key === 'linear' ? item.key : null
                  const personalAccounts = personalProvider
                    ? credentialsFor(credentialsQuery.data ?? null, personalProvider, teamId)
                    : []
                  const own = personalAccounts.at(0)
                  const count = installed.length + personalAccounts.length
                  const ownership = connectionOwnership(installed, sharing, personalAccounts.length)
                  const summary = summarizeConnection(item, installed, githubInstallations)
                  const connectedSummary = plugins.summary(
                    item.key,
                    own
                      ? {
                          text:
                            count > 1
                              ? t('{n} connections', { n: count })
                              : `${t('Only me')} · ${own.login}`,
                          attention: summary?.attention ?? false,
                        }
                      : summary,
                  )

                  return {
                    key: item.card?.key ?? item.key,
                    name: item.name,
                    source: cardSource(item.key, installed),
                    connected: connectedSummary !== null,
                    shared:
                      installed.some((row) => sharing?.[row.key]?.shared === true) ||
                      plugins.nativeShared(item.key),
                    node: (
                      <CatalogConnector
                        key={item.card?.key ?? item.key}
                        item={item}
                        logo={item.card?.rows[0] && <McpCardLogo card={item.card} />}
                        installed={installed}
                        connectedSummary={connectedSummary}
                        sharingSummary={ownership}
                        onActivate={
                          item.card
                            ? undefined
                            : plugins.activate(item, personalProvider, setPersonalProvider)
                        }
                        onAdd={onAdd}
                        onOpen={onOpen}
                      />
                    ),
                  }
                }),
                ...Plugins.personalCards({
                  grid: plugins,
                  items: category.personalItems,
                  credentials: credentialsQuery.data ?? null,
                  onOpenAccount: setPersonalProvider,
                }),
              ],
            }))}
            query={filter.trim()}
            onAddOwn={() => onAdd('mcp')}
            onManage={() => setCatalogTab(plugins.view === 'shared' ? 'shared' : 'mine')}
          />
        )}
      </div>
    </div>
  )
}
