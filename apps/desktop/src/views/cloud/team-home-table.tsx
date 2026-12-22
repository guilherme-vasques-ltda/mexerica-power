// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useMemo, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectorsPageFrame } from '../../mexerica/connectors/host'
import { useConnectorCatalog } from '../../mexerica/use-connector-catalog'
import { McpCardLogo, useMcpIcons, withCustomMcpCards } from '../../mexerica/custom-mcp-grid'
import * as Plugins from '../../mexerica/composio/catalog-grid'
import { STICKY_HEADER, useHeaderHeight } from '../../mexerica/composio/use-header-height'
import { LinearConnectorDetail } from '../../mexerica/linear/LinearConnectorDetail'
import { PERSONAL_CATEGORY, credentialsFor } from '../settings/personalAccounts'
import { matchingPersonalConnectors, nameOf } from '../settings/personalCredentials'

import { CatalogConnector } from './CatalogConnector'
import { ConnectorGroups } from './connector-groups'
import { connectionOwnership } from './connector-ownership'
import { ConnectorSearch } from './connector-search'
import { searchTerms, withVisibleConnectors } from './connector-suggestions'
import { githubConnectedSummary, visibleGithubInstallations } from './github-installation-display'
import { PersonalConnectors } from './personal-connectors'
import { InstalledList } from './team-home-installed'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { PersonalCredentialProvider, GithubInstallation } from '../../types'
import type { AddIntegrationKey, CatalogItem } from '../addIntegrationCatalog'

function summarizeConnection(
  item: CatalogItem,
  installed: IntegrationPlatformRow[],
  githubInstallations: GithubInstallation[],
): { text: string; attention: boolean } | null {
  if (installed.length === 0) return null
  const needing = installed.filter((row) => row.attention)

  if (needing.length > 0) {
    const text =
      installed.length === 1
        ? `${installed[0].account} · ${String(needing[0].attention)}`
        : t('{n} of {total} connections need attention', {
            n: needing.length,
            total: installed.length,
          })

    return { text, attention: true }
  }
  if (item.key === 'github') {
    const github = visibleGithubInstallations(
      githubInstallations,
      installed.map((row) => row.key),
    )

    if (github.length > 0) return { text: githubConnectedSummary(github), attention: false }
  }

  return {
    text:
      installed.length === 1 ? installed[0].account : t('{n} connections', { n: installed.length }),
    attention: false,
  }
}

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
  const catalog = useConnectorCatalog(installedKeys, teamId)
  const terms = useMemo(() => searchTerms(filter), [filter])
  const personal = useMemo(() => matchingPersonalConnectors(terms), [terms])
  const plugins = Plugins.useCatalogGrid({ teamId, filter, catalog, rows, onAdd, onOpen })
  const allCategories = plugins.categories(withVisibleConnectors(catalog, terms, personal))
  const [personalProvider, setPersonalProvider] = useState<PersonalCredentialProvider | null>(null)
  const credentialsQuery = useQuery({
    queryKey: ['catalog-personal-credentials', personalProvider],
    queryFn: () => api.atlasListPersonalCredentials(),
  })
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
  const sharingQuery = useQuery({
    queryKey: ['connector-sharing', teamId, rows.map((row) => row.key).join(',')],
    queryFn: () => api.atlasListTeamConnectors(teamId),
  })
  const sharing = sharingQuery.data?.sharing
  const mcpIcons = useMcpIcons(teamId) ?? null
  const setHeader = Plugins.useConnectorPageHeader(plugins)
  const framed = useContext(ConnectorsPageFrame) && catalogTab === 'browse'
  const [measureHeader, headerStyle] = useHeaderHeight<HTMLElement>()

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
  const openPersonalCredentials = (provider: PersonalCredentialProvider) =>
    setPersonalProvider(provider)

  const search = (
    <ConnectorSearch
      catalog={catalog}
      filter={filter}
      onFilterChange={onFilterChange}
      installed={installedKeys}
      personal={personal.filter((item) => item.provider in PERSONAL_CATEGORY)}
      {...plugins.searchProps(openPersonalCredentials)}
      onPick={(item) => {
        const installed = rows.filter((row) => row.provider === item.key)

        if (item.key === 'github' || item.key === 'linear') openPersonalCredentials(item.key)
        else if (installed.length > 0) onOpen(installed)
        else onAdd(item.key)
      }}
    />
  )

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
    <div className="connector-quiet-focus flex-1" style={headerStyle}>
      <div className="@container w-full px-6 pb-8 pt-2 selectable">
        <header ref={measureHeader} className={catalogTab === 'browse' ? STICKY_HEADER : 'mb-8'}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            {!framed && (
              <h1 className="text-[24px] font-medium tracking-[-0.025em] text-main">
                {catalogTab === 'browse' ? t('Connectors') : t('Manage connections')}
              </h1>
            )}
            {catalogTab === 'browse' && <div className="w-80 max-w-full">{search}</div>}
          </div>
          <p className="mb-5 mt-1.5 text-[13.5px] text-secondary empty:hidden">
            {!framed && t('Connect Nuphos to your code, data, cloud, and everyday tools.')}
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
        {catalogTab === 'mine' && (
          <PersonalConnectors
            teamId={teamId}
            items={personal}
            onOpenAccount={openPersonalCredentials}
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
        {loading && <InstalledList loading rows={[]} filter={filter} onOpen={onOpen} />}

        {catalogTab === 'browse' && (
          <Plugins.ConnectorBrowse
            grid={plugins}
            sections={allCategories.map((category) => ({
              id: category.id,
              title: category.title,
              cards: [
                ...withCustomMcpCards(category.items, rows, mcpIcons).map((item) => {
                  const installed = item.card?.rows ?? rows.filter((r) => r.provider === item.key)
                  const personalProvider =
                    item.key === 'github' || item.key === 'linear' ? item.key : null
                  const own =
                    personalProvider &&
                    credentialsFor(credentialsQuery.data ?? null, personalProvider, teamId).at(0)
                  const summary = summarizeConnection(item, installed, githubInstallations)
                  const connectedSummary = plugins.summary(
                    item.key,
                    own
                      ? {
                          text: installed.length
                            ? t('{n} connections', { n: installed.length + 1 })
                            : `${t('Only me')} · ${own.login}`,
                          attention: summary?.attention ?? false,
                        }
                      : summary,
                  )

                  return {
                    key: item.card?.key ?? item.key,
                    name: item.name,
                    connected: connectedSummary !== null,
                    shared:
                      installed.some((row) => sharing?.[row.key]?.shared === true) ||
                      plugins.flags(item.key).shared,
                    node: (
                      <CatalogConnector
                        key={item.card?.key ?? item.key}
                        item={item}
                        logo={
                          item.card?.rows[0] && (
                            <McpCardLogo
                              address={item.card.rows[0].principal}
                              picked={item.card.icon}
                            />
                          )
                        }
                        installed={installed}
                        connectedSummary={connectedSummary}
                        sharingSummary={connectionOwnership(installed, sharing, own ? 1 : 0)}
                        onActivate={plugins.activate(item, personalProvider, setPersonalProvider)}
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
                  onOpenAccount: openPersonalCredentials,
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
