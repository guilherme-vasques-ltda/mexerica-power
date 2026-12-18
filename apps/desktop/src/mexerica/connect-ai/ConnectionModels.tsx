import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { inputClasses } from '../../views/settings/styles'

import { DEFAULT_MODEL_FILTERS, hiddenByFilters, isBatch, isFreeOrTee } from './modelFilters'

import type { EngineApi } from '../engine/contract'

type Settings = Awaited<ReturnType<EngineApi['engineModels']>>

function announce(teamId: string | undefined, userId: string | undefined) {
  if (userId) void queryClient.invalidateQueries({ queryKey: queryKeys.engineOffer(userId) })
  if (teamId) void queryClient.invalidateQueries({ queryKey: queryKeys.runtimeInstances(teamId) })
  window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
}

export function ConnectionModels({ instanceId, teamId }: { instanceId: string; teamId?: string }) {
  const userId = useCurrentUser()?.id
  const [saved, setSaved] = useState<Settings>()
  const [draft, setDraft] = useState<Settings>()
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState(DEFAULT_MODEL_FILTERS)
  const [busy, setBusy] = useState(true)
  const value = draft ?? saved
  const edit = (patch: (state: Settings) => Settings) => {
    setDraft((prior) => {
      const current = prior ?? saved

      return current ? patch(current) : undefined
    })
  }

  useEffect(() => {
    let mounted = true

    void window.api
      .engineModels(instanceId, 'read')
      .then(async (initial) => {
        if (!mounted) return
        setSaved(initial)
        const refreshed = await window.api.engineModels(instanceId, 'refresh').catch(() => null)

        if (mounted && refreshed) {
          setSaved(refreshed)
          announce(teamId, userId)
        }
      })
      .catch((cause) => {
        if (mounted) toast.apiError(t('Could not load models'), cause)
      })
      .finally(() => {
        if (mounted) setBusy(false)
      })

    return () => {
      mounted = false
    }
  }, [instanceId, teamId, userId])

  const update = async (action: Parameters<EngineApi['engineModels']>[1]) => {
    setBusy(true)
    try {
      setSaved(await window.api.engineModels(instanceId, action))
      setDraft(undefined)
      announce(teamId, userId)
    } catch (cause) {
      toast.apiError(t('Could not load models'), cause, { fallback: t('Try again in a moment.') })
    } finally {
      setBusy(false)
    }
  }

  const shown = value?.models.filter(
    ({ id }) =>
      !hiddenByFilters(id, filters) && id.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const shownIds = new Set(shown?.map(({ id }) => id))
  const setShown = (visible: boolean) =>
    edit((state) => ({
      ...state,
      models: state.models.map((row) => (shownIds.has(row.id) ? { ...row, visible } : row)),
    }))
  const hasBatch = value?.models.some(({ id }) => isBatch(id))
  const hasFreeOrTee = value?.models.some(({ id }) => isFreeOrTee(id))

  return (
    <section className="space-y-2 border-t border-line-control pt-3" aria-label={t('Models')}>
      <label className="flex items-center gap-2 text-xs text-main">
        <Checkbox
          checked={value?.showNew ?? true}
          disabled={!value || busy}
          onCheckedChange={(showNew) => edit((state) => ({ ...state, showNew }))}
        />
        {t('Show new models automatically')}
      </label>
      <input
        className={inputClasses}
        type="search"
        aria-label={t('Search models')}
        placeholder={t('Search models')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {(hasBatch || hasFreeOrTee) && (
        <div className="flex flex-wrap gap-4 text-xs text-main">
          {hasBatch && (
            <label className="flex items-center gap-2">
              <Switch
                checked={filters.batch}
                onChange={(batch) => setFilters({ ...filters, batch })}
              />
              {t('Hide :batch')}
            </label>
          )}
          {hasFreeOrTee && (
            <label className="flex items-center gap-2">
              <Switch
                checked={filters.freeTee}
                onChange={(freeTee) => setFilters({ ...filters, freeTee })}
              />
              {t('Hide :free and :tee')}
            </label>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={!value || busy}
          onClick={() => setShown(true)}
        >
          {t('Select all')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={!value || busy}
          onClick={() => setShown(false)}
        >
          {t('Clear selection')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={busy || Boolean(draft)}
          onClick={() => void update('refresh')}
        >
          {t('Refresh')}
        </Button>
      </div>
      {shown?.length === 0 && (
        <p role="status" className="text-xs text-secondary">
          {t('No matching models')}
        </p>
      )}
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {shown?.map((row) => (
          <li key={row.id}>
            <label className="flex items-center gap-2 py-1 text-xs">
              <Checkbox
                checked={row.visible}
                disabled={busy}
                onCheckedChange={(visible) =>
                  edit((state) => ({
                    ...state,
                    models: state.models.map((item) =>
                      item.id === row.id ? { ...item, visible } : item,
                    ),
                  }))
                }
              />
              <span className="min-w-0 break-all">{row.id}</span>
            </label>
          </li>
        ))}
      </ul>
      {draft && (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => setDraft(undefined)}
          >
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() =>
              void update({
                showNew: draft.showNew,
                visible: draft.models.filter((row) => row.visible).map(({ id }) => id),
              })
            }
          >
            {t('Save')}
          </Button>
        </div>
      )}
    </section>
  )
}
