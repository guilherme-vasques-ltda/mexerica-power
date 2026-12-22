import { queryOptions, useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { useId, useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { customProviderHost } from '../../components/agent/panel/customProviderHost'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { retiredModel } from '../model-catalog/match'
import { useModelCatalog } from '../model-catalog/useModelCatalog'
import { RetiredModelNotice } from '../model-retirement/ModelRetirementNotice'

import { useDefaultModelVisit } from './useDefaultModelVisit'
import { choiceOf, choiceValue } from '../../../shared/mexerica/team-default-model'

import type { ConnectionRow } from './ConnectionList'
import type { Visit } from './useDefaultModelVisit'
import type { ModelSetting, TeamDefaultModel } from '../../../shared/mexerica/team-default-model'

const NONE = 'none'

type Connections = { rows: ConnectionRow[]; inventory?: 'pending' | 'error' | 'success' }

export function DefaultModelPicker({ teamId, ...connections }: { teamId: string } & Connections) {
  const userId = useCurrentUser()?.id

  return userId ? (
    <Opening
      key={JSON.stringify([teamId, userId])}
      teamId={teamId}
      userId={userId}
      {...connections}
    />
  ) : null
}

function Opening({
  teamId,
  userId,
  ...connections
}: {
  teamId: string
  userId: string
} & Connections) {
  const visit = useDefaultModelVisit(teamId, userId)

  return visit ? <Setting key={visit.id} visit={visit} {...connections} /> : null
}

function settingQuery({ scope, id }: Visit) {
  return queryOptions({
    queryKey: queryKeys.teamDefaultModel(scope.teamId, scope.userId, scope.epoch, id),
    queryFn: () => window.api.mexericaTeamDefaultModel(scope),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: 'always',
    retry: false,
    networkMode: 'always',
    refetchInterval: (query) => (query.state.data?.state === 'ready' ? 60_000 : false),
  })
}

function useCatalogs(visit: Visit, eligible: ConnectionRow[], revision: number) {
  const { queryKey } = settingQuery(visit)

  return useQueries(
    {
      queries: eligible.map(({ runtimeId }) => ({
        queryKey: queryKeys.defaultModelCatalog(queryKey, revision, runtimeId),
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          const result = await window.api.mexericaDefaultModelCatalog(visit.scope, runtimeId)

          signal.throwIfAborted()
          if (result.state === 'denied' || result.state === 'ended') {
            const current = queryClient.getQueryState(queryKey)

            if (
              visit.active &&
              current?.dataUpdatedAt === revision &&
              current.fetchStatus === 'idle'
            )
              queryClient.setQueryData<ModelSetting>(queryKey, { state: result.state })
          }

          return result
        },
        gcTime: 0,
        retry: false,
        networkMode: 'always' as const,
        refetchOnWindowFocus: false,
      })),
    },
    queryClient,
  )
}

function Setting({ visit, rows, inventory }: { visit: Visit } & Connections) {
  const restoreFocus = useRef(false)
  const pickerId = useId()
  const { scope } = visit
  const mutation = useMutation(
    {
      mutationFn: async (value: TeamDefaultModel | null) =>
        visit.active
          ? window.api.mexericaSaveTeamDefaultModel(scope, value)
          : { state: 'ended' as const },
      networkMode: 'always',
      gcTime: 0,
    },
    queryClient,
  )
  const saving = mutation.isPending
  const query = settingQuery(visit)
  const preset = useQuery({ ...query, enabled: !saving }, queryClient)
  const reading = preset.isPending || preset.isFetching
  const setting = !reading && preset.isSuccess && preset.data.state === 'ready' ? preset.data : null
  const eligible = setting && !saving ? rows.filter((row) => row.eligibility === 'ready') : []
  const catalogs = useCatalogs(visit, eligible, preset.dataUpdatedAt)
  const publicCatalog = useModelCatalog(scope.teamId)
  const localState = useLocalRuntimeState()

  const denied =
    preset.data?.state === 'denied' ||
    catalogs.some((q) => q.data?.state === 'denied' || q.data?.state === 'ended')
  const failed = preset.isError || preset.data?.state === 'failed'
  const loading =
    reading ||
    inventory === 'pending' ||
    rows.some((row) => row.eligibility === 'loading') ||
    catalogs.some((q) => q.isPending || q.isFetching)
  const connectionError = inventory === 'error' || rows.some((row) => row.eligibility === 'error')
  const catalogError = catalogs.some((q) => q.isError || q.data?.state === 'failed')
  const options = denied
    ? []
    : eligible.flatMap((row, index) => {
        const catalog = catalogs[index]

        if (
          !catalog?.isSuccess ||
          catalog.isFetching ||
          catalog.data.state !== 'ready' ||
          !catalog.data.available
        )
          return []

        return catalog.data.models.map((model) => ({
          value: choiceValue({ runtimeId: row.runtimeId, model: model.value }),
          label: t('{connection} · {model}', { connection: row.label, model: model.name }),
        }))
      })
  const saved = setting?.value
  const selected = saved && options.find((option) => option.value === choiceValue(saved))
  const canEdit = setting?.admin && !denied && !saving
  const canChoose = canEdit && options.length > 0
  // The saved default left the public lists: an administrator hears of it and of a model the same
  // connection offers. Saving it is still their click, through the same checks as the picker.
  const savedCatalog = saved && catalogs[eligible.findIndex((r) => r.runtimeId === saved.runtimeId)]
  const savedModels =
    savedCatalog?.data?.state === 'ready' && savedCatalog.data.available
      ? savedCatalog.data.models
      : []
  const savedModel = saved && {
    value: saved.model,
    name: savedModels.find(({ value }) => value === saved.model)?.name ?? saved.model,
  }
  const retired =
    canChoose && !loading && savedModel && !customProviderHost(localState, saved?.runtimeId)
      ? retiredModel(publicCatalog, savedModel, savedModels)
      : undefined

  useLayoutEffect(() => {
    if (!restoreFocus.current || reading || saving || loading) return
    restoreFocus.current = false
    if (canChoose && document.activeElement === document.body)
      document.getElementById(pickerId)?.focus()
  }, [canChoose, loading, pickerId, reading, saving])
  if (preset.data?.state === 'unsupported' || preset.data?.state === 'ended') return null
  const available = catalogs.some((q) => q.data?.state === 'ready' && q.data.available)
  let status: string | undefined

  if (saving) status = t('Saving…')
  else if (reading) status = t('Loading…')
  else if (denied) status = t('You do not have access to this.')
  else if (failed) status = t('Could not load this setting.')
  else if (loading) status = t('Loading…')
  else if (!setting?.admin) status = t('Only a team administrator can change this.')
  else if (connectionError || catalogError) status = t('Could not load models')
  else if (!rows.length) status = t('No AI connected yet.')
  else if (!options.length)
    status = available
      ? t('The available connections did not list any models.')
      : t('No connection is available. Check the connection list above.')
  else if (saved && !selected) status = t('Model not confirmed')

  const save = (value: TeamDefaultModel | null) => {
    const current = queryClient.getQueryState(query.queryKey)

    if (
      !visit.active ||
      !canEdit ||
      current?.status !== 'success' ||
      current.data !== setting ||
      current.fetchStatus !== 'idle'
    )
      return
    if (value) {
      const key = queryKeys.defaultModelCatalog(
        query.queryKey,
        preset.dataUpdatedAt,
        value.runtimeId,
      )
      const catalog = queryClient.getQueryState(key)

      if (
        !canChoose ||
        catalog?.status !== 'success' ||
        catalog.fetchStatus !== 'idle' ||
        catalog.data !==
          catalogs[eligible.findIndex((row) => row.runtimeId === value.runtimeId)]?.data
      )
        return
    }
    const finish = (result: { state: 'ready' | 'denied' | 'failed' | 'ended' }) => {
      if (!visit.active) return
      if (result.state === 'ready') {
        restoreFocus.current = true
        void preset.refetch()

        return
      }
      queryClient.setQueryData<ModelSetting>(query.queryKey, { state: result.state })
      if (result.state === 'failed')
        toast.error(t('Could not save the default model'), t('Try again in a moment.'))
    }

    mutation.mutate(value, { onSuccess: finish, onError: () => finish({ state: 'failed' }) })
  }

  return (
    <section className="space-y-2" aria-label={t('Default model for new Bots')}>
      <h3 className="text-[13px] font-medium text-main">{t('Default model for new Bots')}</h3>
      <p className="text-xs text-secondary">
        {t('This choice applies to new Bots created on that connection, for the whole team.')}
      </p>
      {canChoose ? (
        <AppSelect
          id={pickerId}
          ariaLabel={t('Default model for new Bots')}
          value={saved ? (selected?.value ?? '') : NONE}
          placeholder={t('Select model')}
          options={[{ value: NONE, label: t('No default') }, ...options]}
          onValueChange={(value) => {
            if (value === NONE) save(null)
            else if (options.some((option) => option.value === value)) save(choiceOf(value))
          }}
        />
      ) : setting && !denied && !saving && !loading ? (
        <p className="text-[13px] text-main break-words">
          {saved ? (selected?.label ?? t('Model not confirmed')) : t('No default')}
        </p>
      ) : null}
      <p role="status" className="text-xs text-secondary">
        {status}
      </p>
      {retired && saved && savedModel && (
        <RetiredModelNotice
          model={savedModel.name}
          detail={t('New Bots still start with it until you choose another one here.')}
          successor={retired.successor?.name}
          onUse={() =>
            retired.successor &&
            save({ runtimeId: saved.runtimeId, model: retired.successor.value })
          }
        />
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {canEdit && saved && !canChoose && (
          <Button size="sm" variant="secondary" onClick={() => save(null)}>
            {t('Clear default')}
          </Button>
        )}
        {!saving &&
          !reading &&
          (failed ||
            denied ||
            connectionError ||
            catalogError ||
            (available && !loading && !options.length)) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (connectionError)
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.runtimeInstances(scope.teamId),
                    exact: true,
                  })
                void preset.refetch()
              }}
            >
              {t('Try again')}
            </Button>
          )}
      </div>
    </section>
  )
}
