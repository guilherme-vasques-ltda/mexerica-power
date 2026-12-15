// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Puzzle, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

import { ConnectForm } from './ConnectForm'
import { useServerProjects } from '../projects/queries'

import { canViewProject } from './model'
import { usePlugins } from './queries'
import { PluginsAlert, ServiceCard } from './ServiceCard'
import { PluginTask } from './Task'
import './plugins.css'

import type { PluginOp } from './contract'

export function PluginsPage({ teamId }: { teamId: string }) {
  const plugins = usePlugins(teamId)
  const projects = useServerProjects(teamId)
  const rows = useAgentSessions(teamId).data ?? []
  const bots = rows.filter((row) => row.isOwner && isBotRow(row))
  const [adding, setAdding] = useState(false)
  const [cancelRequest, setCancelRequest] = useState(0)
  const opener = useRef<HTMLButtonElement>(null)
  const wasAdding = useRef(false)

  useEffect(() => {
    if (wasAdding.current && !adding) opener.current?.focus()
    wasAdding.current = adding
  }, [adding])
  const snapshot = plugins.data
  const operate = (op: PluginOp) => plugins.mutation.mutateAsync(op)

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
              {t('Mexerica works locally by default. You choose when to delegate.')}
            </p>
          </div>
          {adding ? (
            <button className="plugin-button" onClick={() => setCancelRequest((n) => n + 1)}>
              {t('Cancel')}
            </button>
          ) : (
            <button
              ref={opener}
              className="plugin-button primary flex items-center gap-2"
              disabled={!snapshot?.providers.length}
              onClick={() => setAdding(true)}
            >
              <Plus size={16} aria-hidden />
              {t('Add service')}
            </button>
          )}
        </header>
        <div className="plugin-notice">
          {t('You confirm each external action in the chat. New Bots start with no access.')}
        </div>
        <PluginsAlert
          listError={plugins.error}
          saveError={plugins.mutation.error}
          refusal={plugins.mutation.refusal}
          onRetry={() => void plugins.refetch()}
        />
        {plugins.isPending && <p role="status">{t('Loading…')}</p>}
        {snapshot && !snapshot.providers.length && (
          <p role="status">
            {t(
              'Development services are unavailable on this server. Mexerica can still work locally.',
            )}
          </p>
        )}
        {adding && Boolean(snapshot?.providers.length) && (
          <ConnectForm
            providers={snapshot!.providers}
            bots={bots}
            busy={plugins.mutation.isPending}
            onConnect={operate}
            onCancel={() => setAdding(false)}
            cancelRequest={cancelRequest}
          />
        )}
        {snapshot && (
          <>
            <section className="space-y-3" aria-label={t('Connected projects')}>
              <h2 className="font-semibold">{t('Connected projects')}</h2>
              {snapshot.destinations.length === 0 && (
                <p className="text-sm text-secondary">
                  {t('No development services connected yet.')}
                </p>
              )}
              {snapshot.destinations.map((destination) => (
                <ServiceCard
                  viewable={canViewProject(snapshot, destination)}
                  projects={
                    snapshot.features?.includes('projectLink') &&
                    canViewProject(snapshot, destination)
                      ? projects
                      : []
                  }
                  key={destination.id}
                  destination={destination}
                  bots={bots}
                  busy={plugins.mutation.isPending}
                  onOperation={operate}
                />
              ))}
            </section>
            <section className="space-y-4" aria-label={t('Recent tasks')}>
              <h2 className="font-semibold">{t('Recent tasks')}</h2>
              {snapshot.plans.length === 0 && (
                <p className="text-sm text-secondary">
                  {t('Ask a Bot to prepare a development plan in your private chat.')}
                </p>
              )}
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
          </>
        )}
      </main>
    </div>
  )
}
