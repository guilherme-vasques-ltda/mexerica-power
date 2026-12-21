import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { teamMembersQuery } from '../../lib/query/team'

import { choiceOf, choiceValue, parseTeamDefaultModel } from './teamDefaultModel'

import type { ConnectionRow } from './ConnectionList'
import type { TeamDefaultModel } from './teamDefaultModel'

const NONE = 'none'

/** The model a new Bot starts with when nobody picks one; set by a team administrator. */
export function DefaultModelPicker({ teamId, rows }: { teamId: string; rows: ConnectionRow[] }) {
  const me = useCurrentUser()

  return me?.id ? (
    <TeamDefaultModelSetting key={me.id} teamId={teamId} rows={rows} userId={me.id} />
  ) : null
}

function TeamDefaultModelSetting({
  teamId,
  rows,
  userId,
}: {
  teamId: string
  rows: ConnectionRow[]
  userId: string
}) {
  const members = useQuery(teamMembersQuery(teamId), queryClient)
  const admin =
    !members.isError &&
    members.data?.some(
      (member) => member.id === userId && !member.removedAt && member.role === 'ADMINISTRATOR',
    )
  const [saving, setSaving] = useState(false)
  const preset = useQuery(
    {
      queryKey: queryKeys.teamDefaultModel(teamId, userId),
      queryFn: async () => parseTeamDefaultModel(await window.api.mexericaTeamDefaultModel(teamId)),
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
    queryClient,
  )
  const eligible = rows.filter((row) => row.eligibility === 'ready')
  const models = useQueries(
    {
      queries: preset.data?.supported
        ? eligible.map((row) => ({
            queryKey: queryKeys.teamDefaultModelChoices(teamId, userId, row.runtimeId),
            queryFn: () => api.atlasGetRuntimeModelConfig(teamId, row.runtimeId, {}),
            gcTime: 0,
            refetchInterval: 60_000,
          }))
        : [],
    },
    queryClient,
  )

  if (preset.data?.supported === false) return null
  const saved = preset.data?.supported ? preset.data.value : null
  const options = eligible.flatMap((row, index) => {
    const report = models[index]

    if (
      report?.isError ||
      report?.data?.status === 'offline' ||
      report?.data?.reason === 'signed-out'
    )
      return []

    return (report?.data?.options.find((option) => option.kind === 'model')?.options ?? []).map(
      (model) => ({
        value: choiceValue({ runtimeId: row.runtimeId, model: model.value }),
        label: t('{connection} · {model}', { connection: row.label, model: model.name }),
      }),
    )
  })
  const current = saved ? choiceValue(saved) : NONE
  const selected = options.find((option) => option.value === current)
  const label = selected?.label ?? saved?.model ?? t('No default')
  const loading =
    preset.isPending ||
    preset.isFetching ||
    members.isPending ||
    rows.some((row) => row.eligibility === 'loading') ||
    models.some((report) => report.isPending)
  const connectionError = rows.some((row) => row.eligibility === 'error')
  const catalogError = models.some(
    (report) => report.isError || report.data?.reason === 'undiscovered',
  )
  const available = models.some(
    (report) =>
      report.isSuccess && report.data.status !== 'offline' && report.data.reason !== 'signed-out',
  )
  const canEdit = admin && !preset.isError && !preset.isFetching
  const canChoose = canEdit && options.length > 0
  const readError = preset.isError || members.isError
  let status: string | undefined

  if (readError) status = t('Could not load this setting.')
  else if (saving) status = t('Saving…')
  else if (loading && !canChoose) status = t('Loading…')
  else if (!admin) status = t('Only a team administrator can change this.')
  else if (!canChoose) {
    if (connectionError || catalogError) status = t('Could not load models')
    else if (!rows.length) status = t('No AI connected yet.')
    else if (available) status = t('The available connections did not list any models.')
    else status = t('No connection is available. Check the connection list above.')
  }

  const save = async (value: TeamDefaultModel | null) => {
    if (!canEdit || saving) return
    setSaving(true)
    try {
      await window.api.mexericaSaveTeamDefaultModel(teamId, value)
    } catch (cause) {
      toast.apiError(t('Could not save the default model'), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      await queryClient.invalidateQueries({ queryKey: queryKeys.teamDefaultModels(teamId) })
      setSaving(false)
    }
  }

  return (
    <section className="space-y-2" aria-label={t('Default model for new Bots')}>
      <h3 className="text-[13px] font-medium text-main">{t('Default model for new Bots')}</h3>
      <p className="text-xs text-secondary">
        {t('This choice applies to new Bots created on that connection, for the whole team.')}
      </p>
      {canChoose ? (
        <AppSelect
          ariaLabel={t('Default model for new Bots')}
          value={current}
          placeholder={label}
          disabled={saving}
          options={[{ value: NONE, label: t('No default') }, ...options]}
          onValueChange={(value) => {
            if (value === NONE) void save(null)
            else if (options.some((option) => option.value === value)) void save(choiceOf(value))
          }}
        />
      ) : (
        preset.data?.supported && <p className="text-[13px] text-main break-words">{label}</p>
      )}
      <p role="status" className="text-xs text-secondary">
        {status ?? (saved && !selected ? t('Model not confirmed') : undefined)}
      </p>
      {canEdit && saved && !canChoose && !saving && (
        <Button size="sm" variant="secondary" onClick={() => void save(null)}>
          {t('Clear default')}
        </Button>
      )}
      {(readError ||
        (admin && !canChoose && !loading && (models.length > 0 || connectionError))) && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            if (preset.isError) void preset.refetch()
            if (members.isError) void members.refetch()
            if (connectionError)
              void queryClient.invalidateQueries({
                queryKey: queryKeys.runtimeInstances(teamId),
                exact: true,
              })
            if (!canChoose) for (const report of models) void report.refetch()
          }}
        >
          {t('Try again')}
        </Button>
      )}
    </section>
  )
}
