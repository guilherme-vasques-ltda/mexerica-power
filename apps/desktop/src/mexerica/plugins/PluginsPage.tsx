// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Puzzle, Plus } from 'lucide-react'
import { useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { localizedServerError } from '../serverErrors'

import { BotGrants, ConnectForm } from './ConnectForm'
import { canViewProject, targetText, providerNames } from './model'
import { ProviderMark } from './ProviderMark'
import { usePlugins } from './queries'
import { PluginTask } from './Task'
import './plugins.css'

import type { OwnedBot } from './ConnectForm'
import type { SaveRefusal } from './save-error'
import type { Destination, PluginOp } from './contract'

function Service({
  destination,
  bots,
  busy,
  viewable,
  onOperation,
}: {
  destination: Destination
  bots: OwnedBot[]
  busy: boolean
  viewable: boolean
  onOperation: (op: PluginOp) => Promise<unknown>
}) {
  const botCount = bots.filter((bot) => destination.grants[bot.sessionId]).length
  const viewers = bots.filter((bot) => destination.overview?.includes(bot.sessionId)).length
  const [overview, setOverview] = useState(destination.overview ?? [])
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [grants, setGrants] = useState(destination.grants)
  const perform = (op: PluginOp) => {
    void onOperation(op)
      .then(() => {
        setEditing(false)
        setRemoving(false)
      })
      .catch(() => {})
  }

  return (
    <article className="plugin-service">
      <div className="flex items-center gap-4">
        <ProviderMark provider={destination.target.provider} />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">
            {providerNames[destination.target.provider]} · {destination.name}
          </h3>
          <p className="text-sm text-secondary">{destination.detail}</p>
          <p className="mt-1 text-xs text-secondary">{targetText(destination.target)}</p>
          <p className="mt-2 text-xs text-secondary">
            {botCount === 1
              ? t('1 Bot with access')
              : t('{count} Bots with access', { count: botCount })}
            {viewable &&
              viewers > 0 &&
              ` · ${
                viewers === 1
                  ? t('1 Bot sees project progress')
                  : t('{count} Bots see project progress', { count: viewers })
              }`}
          </p>
        </div>
        <button
          className="plugin-button"
          onClick={() => {
            setGrants(destination.grants)
            setOverview(destination.overview ?? [])
            setEditing(!editing)
          }}
        >
          {t('Manage')}
        </button>
      </div>
      {editing && (
        <>
          <BotGrants
            bots={bots}
            grants={grants}
            onChange={setGrants}
            disabled={busy}
            {...(viewable ? { overview: { bots: overview, onChange: setOverview } } : {})}
          />
          {Object.keys(grants)
            .filter((id) => !bots.some((bot) => bot.sessionId === id))
            .map((id) => (
              <button
                key={id}
                className="plugin-button"
                disabled={busy}
                onClick={() => {
                  const next = { ...grants }

                  delete next[id]
                  setGrants(next)
                }}
              >
                {t('Remove')} · {id}
              </button>
            ))}
          <p className="text-sm text-secondary">
            {t(
              'Removing access cancels unsent work. Work already accepted may continue in the service.',
            )}
          </p>
          <div className="flex justify-end gap-3">
            {destination.target.provider === 't3' && destination.target.endpoint && (
              <button
                className="plugin-button"
                disabled={busy}
                onClick={() =>
                  perform({
                    kind: 'reauthorize',
                    id: destination.id,
                    endpoint: destination.target.endpoint ?? '',
                    token: '',
                  })
                }
              >
                {t('Reconnect T3 Code')}
              </button>
            )}
            <button className="plugin-button" disabled={busy} onClick={() => setRemoving(true)}>
              {t('Disconnect')}
            </button>
            <button
              className="plugin-button primary"
              disabled={busy}
              onClick={() => {
                const changed =
                  viewable &&
                  [...overview].sort().join() !== [...(destination.overview ?? [])].sort().join()

                void onOperation({ kind: 'access', id: destination.id, grants })
                  .then(() =>
                    changed
                      ? onOperation({ kind: 'overview', id: destination.id, bots: overview })
                      : undefined,
                  )
                  .then(() => setEditing(false))
                  .catch(() => {})
              }}
            >
              {t('Save access')}
            </button>
          </div>
          {removing && (
            <div className="plugin-notice">
              <p>
                {t('Disconnect this project? This does not stop work already running externally.')}
              </p>
              <div className="mt-2 flex gap-3">
                <button
                  className="plugin-button"
                  disabled={busy}
                  onClick={() => perform({ kind: 'disconnect', id: destination.id })}
                >
                  {t('Confirm disconnect')}
                </button>
                <button onClick={() => setRemoving(false)}>{t('Back')}</button>
              </div>
            </div>
          )}
        </>
      )}
    </article>
  )
}

/** A list that did not load reads as a connection problem; a save the server refused, as its reason. */
function PluginsAlert({
  listError,
  saveError,
  refusal,
  onRetry,
}: {
  listError: unknown
  saveError: boolean
  refusal: SaveRefusal
  onRetry: () => void
}) {
  if (refusal && !listError)
    return (
      <p role="alert" className="text-sm text-error">
        {localizedServerError(refusal.code, refusal.message)}
      </p>
    )
  if (!listError && !saveError) return null

  return (
    <p role="alert" className="text-sm text-error">
      {t('Could not update Plugins. Check your connection and try again.')}{' '}
      <button className="underline" onClick={onRetry}>
        {t('Try again')}
      </button>
    </p>
  )
}

export function PluginsPage({ teamId }: { teamId: string }) {
  const plugins = usePlugins(teamId)
  const rows = useAgentSessions(teamId).data ?? []
  const bots = rows.filter((row) => row.isOwner && isBotRow(row))
  const [adding, setAdding] = useState(false)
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
          <button
            className="plugin-button primary flex items-center gap-2"
            disabled={!snapshot?.providers.length}
            onClick={() => setAdding(true)}
          >
            <Plus size={16} aria-hidden />
            {t('Add service')}
          </button>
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
                <Service
                  viewable={canViewProject(snapshot, destination)}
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
