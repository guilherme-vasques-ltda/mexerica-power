import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { askHome, HomeError } from '../home/client'

import { announcesPageWatch, editablePageWatch, pageWatchInput } from './pageWatch'

import type { AgentTrigger, AgentTriggerPageWatch } from '../../api/agent-trigger-types'

export function usePageWatchEditor(teamId: string, disabled: boolean, trigger?: AgentTrigger) {
  const editable = editablePageWatch(trigger)
  const baseline = trigger?.precheck?.watchPage ? (trigger.precheck.url ?? null) : null
  const [value, setValue] = useState<string | null>(baseline)
  const address = useRef<HTMLInputElement>(null)
  const { data: supported } = useQuery({
    queryKey: [...queryKeys.team(teamId), 'page-watch'],
    queryFn: async () => {
      try {
        return announcesPageWatch(await askHome(teamId, { kind: 'capabilities' }))
      } catch (error) {
        if (error instanceof HomeError && error.status === 404) return false
        throw error
      }
    },
    enabled: Boolean(teamId) && editable,
    staleTime: 300_000,
    retry: false,
  })
  const shown = supported === true && editable
  const isWatching = value !== null
  const changed = value !== baseline
  const visible = shown || changed
  const label = t('Watch page changes')
  const status = !changed && trigger?.precheckState?.lastStatus
  const statusText =
    status === 'error'
      ? t('Could not check')
      : status === 'limited'
        ? t('Daily limit reached')
        : status === 'changed'
          ? t('Page changed')
          : status === 'baseline' || status === 'unchanged'
            ? t('No changes yet')
            : t('Waiting for the first check')

  return {
    changed,
    active: visible && isWatching,
    preparePrecheck(): { ok: true; precheck?: AgentTriggerPageWatch | null } | { ok: false } {
      if (!changed) return { ok: true }
      if (!shown) {
        toast.error(t('Could not change the check'), t('Check your connection and try again.'))

        return { ok: false }
      }
      if (value === null) return { ok: true, precheck: null }
      const input = pageWatchInput(value)

      if (input) return { ok: true, precheck: input }
      toast.error(t('Use an https:// address, without a user or password in it.'))
      address.current?.focus()

      return { ok: false }
    },
    field: visible ? (
      <div className="space-y-2 border-t border-line-control pt-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-main">{label}</span>
          <Switch
            label={label}
            checked={isWatching}
            disabled={disabled}
            onChange={(on) => setValue(on ? '' : null)}
          />
        </div>
        {isWatching && (
          <>
            <label className="block space-y-1 text-secondary">
              <span>{t('Address')}</span>
              <input
                ref={address}
                className={`${fieldClass} block h-9`}
                type="url"
                value={value}
                maxLength={2048}
                placeholder="https://"
                onChange={(event) => setValue(event.target.value)}
              />
            </label>
            <p className="text-xs text-secondary">
              {t(
                'The first check saves a reference. Changes can start up to four runs per UTC day.',
              )}
            </p>
            {baseline && !changed && (
              <p className="text-xs text-secondary" role="status">
                {statusText}
              </p>
            )}
          </>
        )}
        {!shown && (
          <p className="text-xs text-status-warning" role="status">
            {t('Unavailable')}
          </p>
        )}
        {baseline && !isWatching && (
          <p className="text-xs text-status-warning" role="status">
            {t('The automation will run at each scheduled time.')}
          </p>
        )}
      </div>
    ) : null,
  }
}
