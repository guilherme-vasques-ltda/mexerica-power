// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { localizedServerError } from '../serverErrors'

import { ruleChanges, ruleReady } from './auto-rule'
import { BotGrants } from './ConnectForm'
import { detailText, providerNames, sameBots, targetText } from './model'
import { ProviderMark } from './ProviderMark'

import type { OwnedBot } from './ConnectForm'
import type { Destination, PluginOp, SpendUnit } from './contract'
import type { SaveRefusal } from './save-error'

export function ServiceCard({
  destination,
  bots,
  busy,
  viewable,
  autoUnit,
  autoBots,
  projects = [],
  onOperation,
}: {
  destination: Destination
  bots: OwnedBot[]
  busy: boolean
  viewable: boolean
  /** Set only when the server sends by rule and holds this service's spending to a cap. */
  autoUnit?: SpendUnit | undefined
  autoBots: readonly string[]
  /** Mexerica projects this service's work may show in (Projects area); empty hides the choice. */
  projects?: { id: string; name: string }[]
  onOperation: (op: PluginOp) => Promise<unknown>
}) {
  const botCount = bots.filter((bot) => destination.grants[bot.sessionId]).length
  const viewers = bots.filter((bot) => destination.overview?.includes(bot.sessionId)).length
  const [overview, setOverview] = useState(destination.overview ?? [])
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [grants, setGrants] = useState(destination.grants)
  const [rules, setRules] = useState(destination.auto ?? {})
  const senders = bots.filter(({ sessionId }) => destination.auto?.[sessionId]).length
  const acuLimit = destination.target.acuLimit
  const rulesReady =
    !autoUnit ||
    Object.entries(rules).every(
      ([id, rule]) =>
        !autoBots.includes(id) || grants[id] !== 'approve' || ruleReady(autoUnit, rule, acuLimit),
    )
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
        <ProviderMark provider={destination.target.provider} decorative />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">
            {providerNames[destination.target.provider]} · {destination.name}
          </h3>
          <p className="text-sm text-secondary">{detailText(destination)}</p>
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
            {autoUnit &&
              senders > 0 &&
              ` · ${
                senders === 1
                  ? t('1 Bot sends with limits')
                  : t('{count} Bots send with limits', { count: senders })
              }`}
          </p>
        </div>
        <button
          className="plugin-button"
          onClick={() => {
            setGrants(destination.grants)
            setRules(destination.auto ?? {})
            setOverview(destination.overview ?? [])
            setEditing(!editing)
          }}
        >
          {t('Manage')}
        </button>
      </div>
      {editing && (
        <>
          {projects.length > 0 && (
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>{t('Show its work in Projects')}</span>
              <AppSelect
                ariaLabel={t('Show its work in Projects')}
                value={destination.mexericaProjectId ?? 'none'}
                disabled={busy}
                className="min-w-0"
                onValueChange={(value) =>
                  void onOperation({
                    kind: 'linkProject',
                    id: destination.id,
                    projectId: value === 'none' ? null : value,
                  }).catch(() => {})
                }
                options={[
                  { value: 'none', label: t('Do not show') },
                  ...projects.map((project) => ({ value: project.id, label: project.name })),
                ]}
              />
            </label>
          )}
          <BotGrants
            bots={bots}
            grants={grants}
            onChange={setGrants}
            disabled={busy}
            {...(viewable ? { overview: { bots: overview, onChange: setOverview } } : {})}
            {...(autoUnit
              ? {
                  auto: {
                    unit: autoUnit,
                    bots: autoBots,
                    ...(acuLimit !== undefined ? { acuLimit } : {}),
                    rules,
                    onChange: setRules,
                  },
                }
              : {})}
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
              disabled={busy || !rulesReady}
              onClick={() => {
                const changed = viewable && !sameBots(overview, destination.overview ?? [])
                const ruleOps = autoUnit
                  ? ruleChanges(destination.id, destination.auto ?? {}, rules, grants)
                  : []

                void onOperation({ kind: 'access', id: destination.id, grants })
                  .then(
                    () =>
                      changed &&
                      onOperation({ kind: 'overview', id: destination.id, bots: overview }),
                  )
                  .then(async () => {
                    for (const op of ruleOps) await onOperation(op)
                  })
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
export function PluginsAlert({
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
