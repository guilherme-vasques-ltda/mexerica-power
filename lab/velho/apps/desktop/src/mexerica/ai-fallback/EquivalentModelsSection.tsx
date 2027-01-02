import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { parseEquivalentModels } from '../../../shared/mexerica/equivalent-models'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { modelChoiceLabel } from '../../lib/configLabels'
import { queryClient } from '../../lib/query/client'
import { runtimeFallbackQuery, runtimeInstancesQuery } from '../../lib/query/runtime'
import { teamMembersQuery } from '../../lib/query/team'
import { agentDisplayName } from '../../views/settings/agentPresentation'

import { equivalentModelsQuery, fallbackModelChoicesQuery } from './queries'

import type {
  EquivalentModel,
  EquivalentModels,
  EquivalentModelsPatch,
} from '../../../shared/mexerica/equivalent-models'
import type { RuntimeInstance } from '../../types/runtime'

const MAX_MODELS = 12

function ModelRow({
  teamId,
  instance,
  disabled,
  model,
  onSelect,
}: {
  teamId: string
  instance: RuntimeInstance | undefined
  disabled: boolean
  model: string
  onSelect: (model: string) => void
}) {
  const id = useId()
  const query = useQuery(
    { ...fallbackModelChoicesQuery(teamId, instance?.id ?? ''), enabled: Boolean(instance) },
    queryClient,
  )
  const models = query.data ?? []
  const options = models.map((choice) => ({ value: choice.value, label: modelChoiceLabel(choice) }))

  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <label htmlFor={id} className="min-w-0 break-words text-[13px] text-main">
        {instance ? agentDisplayName(instance) : t('Unavailable connection')}
      </label>
      <AppSelect
        id={id}
        className="min-w-0 basis-56"
        triggerClassName="w-full"
        size="sm"
        value={model}
        options={[
          {
            value: '',
            label: query.isFetching ? t('Loading…') : options.length ? t('None') : t('Unavailable'),
          },
          ...(model && !models.some(({ value }) => value === model)
            ? [{ value: model, label: t('Unavailable') }]
            : []),
          ...options,
        ]}
        disabled={disabled || (!model && !options.length)}
        onValueChange={onSelect}
      />
    </li>
  )
}

function EditableGroup({
  teamId,
  settings,
  pending,
  save,
}: {
  teamId: string
  settings: EquivalentModels
  pending: boolean
  save: (patch: EquivalentModelsPatch, onSuccess?: () => void) => void
}) {
  const [draft, setDraft] = useState<EquivalentModel[] | null>(null)
  const connections = useQuery(runtimeInstancesQuery(teamId), queryClient)
  const order = useQuery(runtimeFallbackQuery(teamId), queryClient)
  const models = draft ?? settings.models
  const links = Object.entries(order.data ?? {}).flatMap(([id, next]) => (next ? [id, next] : []))
  const candidates = (connections.data ?? []).filter(
    (entry) =>
      entry.provider !== 'mexerica-engine' && !entry.local?.shared && links.includes(entry.id),
  )
  const byId = new Map(candidates.map((entry) => [entry.id, entry]))
  const ids = [...new Set([...byId.keys(), ...models.map(({ runtimeId }) => runtimeId)])]
  const update = (runtimeId: string, model: string) => {
    const other = models.filter((entry) => entry.runtimeId !== runtimeId)

    setDraft(model ? [...other, { runtimeId, model }] : other)
  }
  const ready = settings.enabled && !pending && !connections.isPending && !order.isPending
  const saved = new Map(settings.models.map(({ runtimeId, model }) => [runtimeId, model]))
  const changed =
    models.length !== saved.size ||
    models.some(({ runtimeId, model }) => saved.get(runtimeId) !== model)

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-main">{t('Equivalent AI models')}</h3>
          <p className="text-xs text-secondary">
            {t(
              'When a model in this group runs out or fails, the conversation only switches to another model in the group.',
            )}
          </p>
        </div>
        <Switch
          checked={settings.enabled}
          disabled={pending}
          label={t('Use equivalent AI models')}
          onChange={(enabled) => save({ enabled })}
        />
      </div>
      {settings.enabled && (
        <>
          {(connections.isError || order.isError) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void connections.refetch()
                void order.refetch()
              }}
            >
              {t('Try again')}
            </Button>
          )}
          {!connections.isError && !order.isError && (
            <p className="text-xs text-secondary">
              {connections.isPending || order.isPending
                ? t('Loading…')
                : ids.length
                  ? t(
                      'Choose one model per connection, or leave all blank to keep the usual order.',
                    )
                  : t('Add connections to the order before choosing equivalent models.')}
            </p>
          )}
          {ids.length > 0 && (
            <ul className="space-y-2">
              {ids.map((runtimeId) => {
                const model = models.find((entry) => entry.runtimeId === runtimeId)?.model ?? ''

                return (
                  <ModelRow
                    key={runtimeId}
                    teamId={teamId}
                    instance={byId.get(runtimeId)}
                    disabled={!ready || (!model && models.length >= MAX_MODELS)}
                    model={model}
                    onSelect={(next) => update(runtimeId, next)}
                  />
                )
              })}
            </ul>
          )}
          {models.length === 1 && (
            <p className="text-xs text-secondary">
              {t('Choose at least two models to make a group.')}
            </p>
          )}
          {models.length >= MAX_MODELS && (
            <p className="text-xs text-secondary">{t('The group has reached its model limit.')}</p>
          )}
          {ids.length > 0 && (
            <Button
              size="sm"
              disabled={!ready || !changed || models.length === 1}
              onClick={() => save({ models }, () => setDraft(null))}
            >
              {pending ? t('Saving…') : t('Save changes')}
            </Button>
          )}
        </>
      )}
    </>
  )
}

export function EquivalentModelsSection({ teamId, userId }: { teamId: string; userId: string }) {
  const { data: members } = useQuery(teamMembersQuery(teamId), queryClient)
  const admin = members?.some(
    (member) => member.id === userId && !member.removedAt && member.role === 'ADMINISTRATOR',
  )
  const query = equivalentModelsQuery(teamId, userId)
  const settings = useQuery({ ...query, enabled: admin === true }, queryClient)
  const mutation = useMutation(
    {
      mutationFn: async (patch: EquivalentModelsPatch) => {
        const response = parseEquivalentModels(
          await window.api.mexericaSaveEquivalentModels(teamId, patch),
        )

        if (!response) throw new Error('Invalid equivalent models response')

        return response
      },
      onSuccess: (response) => queryClient.setQueryData(query.queryKey, response),
      onError: () => toast.error(t('Could not save'), t('Try again in a moment.')),
    },
    queryClient,
  )

  if (!admin || (!settings.data && !settings.isError)) return null

  return (
    <section
      aria-label={t('Equivalent AI models')}
      className="space-y-3 rounded-xl bg-surface-raised p-4"
    >
      {settings.data ? (
        <EditableGroup
          key={`${teamId}:${userId}`}
          teamId={teamId}
          settings={settings.data}
          pending={mutation.isPending}
          save={(patch, onSuccess) => mutation.mutate(patch, { onSuccess })}
        />
      ) : (
        <>
          <h3 className="text-sm font-semibold text-main">{t('Equivalent AI models')}</h3>
          <Button size="sm" variant="secondary" onClick={() => void settings.refetch()}>
            {t('Try again')}
          </Button>
        </>
      )}
    </section>
  )
}
