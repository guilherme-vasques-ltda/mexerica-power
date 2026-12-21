import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { DEFAULT_AUTO_COMPACTION } from '../../../shared/mexerica/auto-compaction'
import {
  DEFAULT_PREPARE_AT,
  PREPARE_MIN,
  TOKEN_STEP,
  validSummaryLimits,
} from '../../../shared/mexerica/openai-background-summary'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { AiSettingsPart } from '../ai-for-bots/AiSettingsPart'

import type {
  SummaryLimits,
  SummaryOffer,
  SummaryTarget,
} from '../../../shared/mexerica/openai-background-summary'

function phaseLabel(phase: SummaryOffer['phase']) {
  switch (phase) {
    case 'off':
      return t('Off')
    case 'waiting':
      return t('On')
    case 'preparing':
      return t('Preparing…')
    case 'ready':
      return t('Ready')
    case 'applied':
      return t('Summary applied')
    case 'failed':
      return t('Not available')
  }
}

export function BackgroundSummaryControls({
  target,
  userId,
}: {
  target: SummaryTarget | null
  userId: string
}) {
  const key = ['openai-background-summary', userId, target] as const
  const offer = useQuery(
    {
      queryKey: key,
      queryFn: () => window.api.mexericaBackgroundSummary(target!),
      enabled: target !== null && typeof window.api?.mexericaBackgroundSummary === 'function',
      refetchOnMount: 'always',
      refetchInterval: (query) => {
        const phase = query.state.data?.phase

        return phase === 'preparing' || phase === 'waiting' || phase === 'ready' ? 2000 : false
      },
    },
    queryClient,
  )
  const [draft, setDraft] = useState<SummaryLimits>()
  const mutation = useMutation(
    {
      mutationFn: async (limits: SummaryLimits | null) => {
        const saved = await window.api.mexericaSaveBackgroundSummary(target!, limits)

        if (!saved) throw new Error('Unavailable')

        return saved
      },
      onSuccess: (saved) => {
        queryClient.setQueryData(key, saved)
        setDraft(undefined)
      },
      onError: () => toast.error(t('Could not save')),
    },
    queryClient,
  )
  const status = offer.isError ? null : offer.data
  const id = useId()

  if (!status)
    return (
      <AiSettingsPart title={t('Background summaries')}>
        <p className="text-xs text-secondary" role="status">
          {target && offer.isFetching
            ? t('Loading…')
            : t('Background summaries are available after a reply on supported OpenAI models.')}
        </p>
      </AiSettingsPart>
    )

  const applyAt = Math.min(status.maxApplyAt, DEFAULT_AUTO_COMPACTION.compactAtTokens)
  const suggested = { applyAt, prepareAt: Math.min(applyAt - TOKEN_STEP, DEFAULT_PREPARE_AT) }
  const values = draft ?? status.limits ?? suggested
  const valid = validSummaryLimits(values, status.maxApplyAt)
  const changed =
    values.applyAt !== status.limits?.applyAt || values.prepareAt !== status.limits.prepareAt
  const saving = mutation.isPending

  return (
    <AiSettingsPart title={t('Background summaries')}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && changed && !saving) mutation.mutate(values)
        }}
      >
        <p className="text-xs text-secondary">
          {t(
            'Only for this conversation on this computer. OpenAI may charge to prepare a summary.',
          )}
        </p>
        <p className="text-xs font-medium text-main" role="status">
          {phaseLabel(status.phase)}
        </p>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ['prepareAt', t('Prepare at (tokens)')],
              ['applyAt', t('Apply at (tokens)')],
            ] as const
          ).map(([field, label]) => (
            <label className="space-y-1 text-xs text-main" key={field}>
              <span className="block">{label}</span>
              <input
                className={`${fieldClass} h-9 tabular-nums aria-invalid:border-danger`}
                name={field}
                type="number"
                min={PREPARE_MIN}
                max={status.maxApplyAt}
                step={TOKEN_STEP}
                value={Number.isNaN(values[field]) ? '' : values[field]}
                onChange={(event) =>
                  setDraft({ ...values, [field]: event.currentTarget.valueAsNumber })
                }
                disabled={saving}
                aria-invalid={draft && !valid ? true : undefined}
                aria-describedby={id}
              />
            </label>
          ))}
        </div>
        <p id={id} className={draft && !valid ? 'text-xs text-danger' : 'text-xs text-secondary'}>
          {t('Prepare earlier than you apply. The maximum is {limit} tokens for this model.', {
            limit: status.maxApplyAt.toLocaleString(locale),
          })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit" disabled={saving || !valid || !changed}>
            {saving ? t('Saving…') : status.limits ? t('Save changes') : t('Allow summaries')}
          </Button>
          {status.limits && (
            <Button
              size="sm"
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => mutation.mutate(null)}
            >
              {t('Turn off')}
            </Button>
          )}
          <Button
            size="sm"
            type="button"
            variant="ghost"
            disabled={
              saving ||
              (values.applyAt === suggested.applyAt && values.prepareAt === suggested.prepareAt)
            }
            onClick={() => setDraft(suggested)}
          >
            {t('Restore default')}
          </Button>
        </div>
      </form>
    </AiSettingsPart>
  )
}
