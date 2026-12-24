// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Plus, Puzzle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { componentName, hasUpdate } from '../../../shared/mexerica/plugin-components'
import { openInApp } from '../../app/workspace/openInApp'
import { Modal } from '../../components/Modal'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { AREAS } from '../areas/catalog'
import { useServerProjects } from '../projects/queries'

import { AreaTiles } from './AreaTiles'
import { autoUnit } from './auto-rule'
import { ComponentDetail, ComponentTile } from './ComponentTile'
import { ConnectForm } from './ConnectForm'
import { canViewProject, offeredServices, providerNames } from './model'
import { PlatformGroup } from './platform/PlatformGroup'
import { platformCount, usePlatformCards } from './platform/use-platform-cards'
import { PluginGroup, PluginTile } from './PluginTile'
import { ProviderMark } from './ProviderMark'
import { usePlugins } from './queries'
import { PluginsAlert, ServiceCard } from './ServiceCard'
import { PluginTask } from './Task'
import { runComponentAction, usePluginComponents } from './use-plugin-components'
import './plugins.css'

import type { ComponentId } from '../../../shared/mexerica/plugin-components'
import type { PluginOp, Provider } from './contract'

type Tab = 'installed' | 'available' | 'updates'
type Selected = { destination: string } | { component: ComponentId }

const TABS: { id: Tab; label: () => string }[] = [
  { id: 'installed', label: () => t('Installed|plugins') },
  { id: 'available', label: () => t('Available') },
  { id: 'updates', label: () => t('Updates') },
]

export function PluginsPage({ teamId, userId }: { teamId: string; userId: string }) {
  const plugins = usePlugins(teamId)
  const projects = useServerProjects(teamId)
  const rows = useAgentSessions(teamId).data ?? []
  const bots = rows.filter((row) => row.isOwner && isBotRow(row))
  const components = usePluginComponents()
  const [tab, setTab] = useState<Tab>('installed')
  const [selected, setSelected] = useState<Selected | null>(null)
  const [connecting, setConnecting] = useState<Provider[] | null>(null)
  const [cancelRequest, setCancelRequest] = useState(0)
  const opener = useRef<HTMLButtonElement>(null)
  const wasConnecting = useRef(false)

  useEffect(() => {
    if (wasConnecting.current && !connecting) opener.current?.focus()
    wasConnecting.current = Boolean(connecting)
  }, [connecting])
  const snapshot = plugins.data
  const operate = (op: PluginOp) => plugins.mutation.mutateAsync(op)
  const destinations = snapshot?.destinations ?? []
  const connected = new Set(destinations.map((destination) => destination.target.provider))
  const providers = snapshot ? offeredServices(snapshot) : []
  const platform = usePlatformCards(teamId)
  const lists = {
    installed: {
      destinations,
      components: components.filter((status) => status.installed),
      providers: [] as Provider[],
    },
    available: {
      destinations: [],
      components: components.filter((status) => !status.installed),
      providers: providers.filter((provider) => !connected.has(provider)),
    },
    updates: { destinations: [], components: components.filter(hasUpdate), providers: [] },
  }
  const shown = lists[tab]
  const count = (id: Tab) =>
    (id === 'installed' ? AREAS.length : 0) +
    lists[id].destinations.length +
    lists[id].components.length +
    lists[id].providers.length +
    platformCount(platform, id)
  const destination =
    selected && 'destination' in selected
      ? destinations.find((item) => item.id === selected.destination)
      : undefined
  const component =
    selected && 'component' in selected
      ? components.find((item) => item.id === selected.component)
      : undefined
  const bound = (bot: Record<string, unknown>) => Object.keys(bot).length

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <main className="plugins-page">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <Puzzle aria-hidden size={24} />
              {t('Plugins')}
            </h1>
            <p className="mt-2 text-secondary">
              {t(
                'Choose what stays in your Mexerica. Install, update or turn off whenever you like.',
              )}
            </p>
          </div>
          {connecting ? (
            <button className="plugin-button" onClick={() => setCancelRequest((n) => n + 1)}>
              {t('Cancel')}
            </button>
          ) : (
            <button
              ref={opener}
              className="plugin-button primary flex items-center gap-2"
              disabled={!providers.length}
              onClick={() => setConnecting(providers)}
            >
              <Plus size={16} aria-hidden />
              {t('Add service')}
            </button>
          )}
        </header>
        <PluginsAlert
          listError={plugins.error}
          saveError={plugins.mutation.error}
          refusal={plugins.mutation.refusal}
          onRetry={() => void plugins.refetch()}
        />
        {snapshot && !providers.length && (
          <p role="status">
            {t(
              'Development services are unavailable on this server. Mexerica can still work locally.',
            )}
          </p>
        )}
        {connecting && providers.length > 0 && (
          <ConnectForm
            providers={connecting}
            bots={bots}
            busy={plugins.mutation.isPending}
            onConnect={operate}
            onCancel={() => setConnecting(null)}
            cancelRequest={cancelRequest}
          />
        )}
        <div className="plugin-tabs" role="tablist" aria-label={t('Plugins')}>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label()}
              <span
                className="plugin-tab-count"
                data-hot={(item.id === 'updates' && count('updates') > 0) || undefined}
              >
                {count(item.id)}
              </span>
            </button>
          ))}
        </div>
        {plugins.isPending && <p role="status">{t('Loading…')}</p>}
        {count(tab) === 0 && !plugins.isPending && (
          <p className="plugin-empty" role="status">
            {tab === 'updates'
              ? t('Everything is up to date.')
              : tab === 'available'
                ? t('Nothing else to add on this server right now.')
                : t('Nothing installed yet. See what is available.')}
          </p>
        )}
        {tab === 'installed' && <AreaTiles userId={userId} />}
        {(shown.destinations.length > 0 || shown.providers.length > 0) && (
          <PluginGroup title={t('Services')}>
            {shown.destinations.map((item) => (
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
                  <button
                    className="plugin-button"
                    onClick={() => setSelected({ destination: item.id })}
                  >
                    {t('Manage')}
                  </button>
                }
                onOpen={() => setSelected({ destination: item.id })}
              />
            ))}
            {shown.providers.map((provider) => (
              <PluginTile
                key={provider}
                logo={<ProviderMark provider={provider} decorative />}
                name={providerNames[provider]}
                description={t('Bots hand code tasks to this service.')}
                meta={t('Service')}
                action={
                  <button
                    className="plugin-button primary"
                    onClick={() => setConnecting([provider])}
                  >
                    {t('Connect')}
                  </button>
                }
                onOpen={() => setConnecting([provider])}
              />
            ))}
          </PluginGroup>
        )}
        {shown.components.length > 0 && (
          <PluginGroup title={t('Downloaded components')}>
            {shown.components.map((status) => (
              <ComponentTile
                key={status.id}
                status={status}
                onAction={(action) => void runComponentAction(status.id, action)}
                onOpen={() => setSelected({ component: status.id })}
              />
            ))}
          </PluginGroup>
        )}
        <PlatformGroup teamId={teamId} userId={userId} tab={tab} platform={platform} />
        {tab === 'installed' && snapshot && snapshot.plans.length > 0 && (
          <section className="space-y-4" aria-label={t('Recent tasks')}>
            <h2 className="plugin-group-title">{t('Recent tasks')}</h2>
            {snapshot.plans.slice(0, 20).map((plan) => (
              <PluginTask
                key={plan.id}
                plan={plan}
                onOpen={() =>
                  openInApp(
                    pageLocationForNavigation(
                      emptyNavigation({ kind: 'team', teamId }, 'team.agent', {
                        agentSessionId: plan.sessionId,
                      }),
                    ).href,
                  )
                }
              />
            ))}
          </section>
        )}
        <p className="plugin-notice">
          {t('You confirm each external action in the chat. New Bots start with no access.')}
        </p>
      </main>
      <Modal
        open={Boolean(destination)}
        onClose={() => setSelected(null)}
        title={destination ? providerNames[destination.target.provider] : ''}
        width={640}
      >
        {destination && snapshot && (
          <ServiceCard
            viewable={canViewProject(snapshot, destination)}
            autoUnit={autoUnit(snapshot, destination)}
            autoBots={snapshot?.autoDispatchBots ?? []}
            projects={
              snapshot.features?.includes('projectLink') && canViewProject(snapshot, destination)
                ? projects
                : []
            }
            destination={destination}
            bots={bots}
            busy={plugins.mutation.isPending}
            onOperation={operate}
          />
        )}
      </Modal>
      <Modal
        open={Boolean(component)}
        onClose={() => setSelected(null)}
        title={component ? componentName(component.id) : ''}
        width={520}
      >
        {component && (
          <ComponentDetail
            status={component}
            onAction={(action) => void runComponentAction(component.id, action)}
          />
        )}
      </Modal>
    </div>
  )
}
