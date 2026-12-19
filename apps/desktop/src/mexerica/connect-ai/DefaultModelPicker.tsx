import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { teamMembersQuery } from '../../lib/query/team'

import { choiceOf, choiceValue, parseTeamDefaultModel } from './teamDefaultModel'

import type { ConnectionRow } from './ConnectionList'
import type { TeamDefaultModel } from './teamDefaultModel'

const NONE = 'none'
const defaultKey = (teamId: string) => ['mexerica-team-default-model', teamId] as const

async function modelChoices(teamId: string, runtimeId: string) {
  const config = await api.atlasGetRuntimeModelConfig(teamId, runtimeId, {})

  return config.options.find((option) => option.kind === 'model')?.options ?? []
}

/** The model a new Bot starts with when nobody picks one; set by a team administrator. */
export function DefaultModelPicker({ teamId, rows }: { teamId: string; rows: ConnectionRow[] }) {
  const me = useCurrentUser()
  const { data: members } = useQuery(teamMembersQuery(teamId), queryClient)
  const admin = members?.some(
    (member) => member.id === me?.id && !member.removedAt && member.role === 'ADMINISTRATOR',
  )
  const [saving, setSaving] = useState(false)
  const { data } = useQuery(
    {
      queryKey: defaultKey(teamId),
      queryFn: async () => parseTeamDefaultModel(await window.api.mexericaTeamDefaultModel(teamId)),
    },
    queryClient,
  )
  const models = useQueries(
    {
      queries: rows.map((row) => ({
        queryKey: ['mexerica-default-model-choices', teamId, row.runtimeId],
        queryFn: () => modelChoices(teamId, row.runtimeId),
        enabled: data?.supported === true,
        staleTime: 60_000,
      })),
    },
    queryClient,
  )

  if (!data?.supported) return null
  const options = rows.flatMap((row, index) =>
    (models[index]?.data ?? []).map((model) => ({
      value: choiceValue({ runtimeId: row.runtimeId, model: model.value }),
      label: t('{connection} · {model}', { connection: row.label, model: model.name }),
    })),
  )
  const current = data.value ? choiceValue(data.value) : NONE

  const save = async (value: TeamDefaultModel | null) => {
    setSaving(true)
    try {
      await window.api.mexericaSaveTeamDefaultModel(teamId, value)
    } catch (cause) {
      toast.apiError(t('Could not save the default model'), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      await queryClient.invalidateQueries({ queryKey: defaultKey(teamId) })
      setSaving(false)
    }
  }

  return (
    <section className="space-y-2" aria-label={t('Default model for new Bots')}>
      <h3 className="text-[13px] font-medium text-main">{t('Default model for new Bots')}</h3>
      <p className="text-xs text-secondary">
        {t('A new Bot starts with it when nobody picks a model. It applies to the whole team.')}
      </p>
      <AppSelect
        ariaLabel={t('Default model for new Bots')}
        value={current}
        disabled={!admin || saving}
        options={[
          { value: NONE, label: t('No default') },
          ...(data.value && !options.some((option) => option.value === current)
            ? [{ value: current, label: data.value.model }]
            : []),
          ...options,
        ]}
        onValueChange={(value) => void save(value === NONE ? null : choiceOf(value))}
      />
      {!admin && (
        <p className="text-xs text-tertiary">{t('Only a team administrator can change this.')}</p>
      )}
    </section>
  )
}
