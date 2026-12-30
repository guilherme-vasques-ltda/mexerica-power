import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, useSyncExternalStore } from 'react'

import { api } from '../../api'
import { isNetworkError } from '../../api/errors'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { t } from '../../i18n'
import { showBotTrigger } from '../../lib/botDetailsPanel'
import { queryKeys } from '../../lib/query/keys'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { useShowsNextPrompt } from '../next-prompt/preference'

import { agendaSuggestion } from './agenda'
import { AgendaReview } from './AgendaReview'
import { AgendaSuggestion } from './AgendaSuggestion'

import type { AgentPersistedMessage } from '../../api'
import type { RoutineAgendaOffer } from '../../api/agent-trigger-types'
import type { AgendaScope } from './AgendaSuggestion'

function listen(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener('routine-agenda-quiet', onChange)

  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener('routine-agenda-quiet', onChange)
  }
}

export function useAgendaSuggestion({
  messages,
  enabled,
  ...scope
}: AgendaScope & { messages: readonly AgentPersistedMessage[]; enabled: boolean }) {
  const { teamId, userId, channelId, botId, botName } = scope
  const show = useShowsNextPrompt()
  // Keep the cadence of the optional trial and its device-local, two-week dismissal.
  const trial = readLocalStorage('mexerica.agenda.distinctDays.' + userId) === '1'
  const quietKey = JSON.stringify(['agenda-quiet-until', teamId, userId, botId])
  const quiet = useSyncExternalStore(
    listen,
    () => trial && Number(readLocalStorage(quietKey)) > Date.now(),
    () => false,
  )
  const offer = useMemo(
    () =>
      enabled && show
        ? agendaSuggestion(
            messages,
            userId,
            botId,
            t('Show my next automations'),
            new Date(),
            trial ? viewerTimeZone() : undefined,
          )
        : null,
    [enabled, show, messages, userId, botId, trial],
  )
  const client = useQueryClient()
  const key = queryKeys.triggerList(teamId, 'routine-agenda', userId, channelId, botId)
  const read = useQuery({
    queryKey: key,
    queryFn: () => api.readRoutineAgenda(teamId, channelId, botId),
    enabled,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })
  const model = read.data
  const draft =
    model?.state === 'created' && model.trigger.routineAgenda === 'review' ? model.trigger : null
  const [opened, setOpened] = useState<string>()
  const mark = JSON.stringify([teamId, userId, channelId, botId])

  if (draft && opened !== mark) setOpened(mark)
  if (!enabled || !model) return null
  if (
    opened === mark &&
    (model.state === 'unavailable' || (read.isError && !isNetworkError(read.error)))
  )
    return (
      <p role="status" className="mx-4 mb-1.5 text-xs text-secondary">
        {t('This trigger is no longer available. It was deleted, or you no longer have access.')}
      </p>
    )
  if (draft)
    return (
      <div className="mx-4 mb-1.5 rounded-xl border border-line-control/60 bg-surface-raised">
        <AgendaReview
          key={draft.id}
          trigger={draft}
          teamId={teamId}
          botName={botName}
          onUpdated={(trigger) =>
            client.setQueryData<RoutineAgendaOffer>(key, () => ({ state: 'created', trigger }))
          }
          onReload={read.refetch}
        />
      </div>
    )
  if (model.state !== 'available' || !offer || quiet) return null

  return (
    <AgendaSuggestion
      key={JSON.stringify([mark, scope.channelId, offer])}
      {...scope}
      offerId={offer}
      onTrialDismiss={
        trial
          ? () => {
              writeLocalStorage(quietKey, String(Date.now() + 14 * 86_400_000))
              window.dispatchEvent(new window.Event('routine-agenda-quiet'))
            }
          : undefined
      }
      onChoice={(next) => {
        if (next.state === 'existing') showBotTrigger(botId, next.triggerId)
        client.setQueryData(key, next)
      }}
    />
  )
}
