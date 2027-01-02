import { DirectionProvider } from '@base-ui/react/direction-provider'
import { Slider } from '@base-ui/react/slider'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'

import {
  COMPACT_AT_MAX,
  COMPACT_AT_MIN,
  COMPACT_AT_STEP,
  DEFAULT_AUTO_COMPACTION,
  parseAutoCompaction,
} from '../../../shared/mexerica/auto-compaction'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { isRtlLocale, locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { teamMembersQuery } from '../../lib/query/team'
import { AiSettingsPart } from '../ai-for-bots/AiSettingsPart'

import { autoCompactionQuery } from './queries'

import type { AutoCompactionPatch } from '../../../shared/mexerica/auto-compaction'

const compactNumber = new Intl.NumberFormat(locale, { notation: 'compact' })
const defaultLimit = DEFAULT_AUTO_COMPACTION.compactAtTokens
const stops = [COMPACT_AT_MIN, defaultLimit, 500_000, COMPACT_AT_MAX]

function ConversationLimit({
  value,
  disabled,
  onChange,
}: {
  value: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  const label = useId()

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span id={label} className="font-medium text-main">
          {t('Conversation space limit')}
        </span>
        <span className="font-semibold tabular-nums text-main">{compactNumber.format(value)}</span>
      </div>
      <DirectionProvider direction={isRtlLocale(locale) ? 'rtl' : 'ltr'}>
        <Slider.Root
          value={value}
          min={COMPACT_AT_MIN}
          max={COMPACT_AT_MAX}
          step={COMPACT_AT_STEP}
          thumbAlignment="edge"
          disabled={disabled}
          onValueChange={onChange}
        >
          <Slider.Control className="flex h-8 cursor-pointer touch-none select-none items-center data-[disabled]:cursor-default">
            <Slider.Track className="relative h-1.5 w-full rounded-full bg-line-control">
              <Slider.Indicator className="rounded-full bg-action-primary data-[disabled]:bg-line-control" />
              <Slider.Thumb
                aria-labelledby={label}
                getAriaValueText={(_formatted, limit) => limit.toLocaleString(locale)}
                className="size-6 rounded-full border border-action-primary bg-surface outline-none focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-line-focus data-[disabled]:border-tertiary data-[disabled]:bg-surface-sunken"
              />
            </Slider.Track>
          </Slider.Control>
        </Slider.Root>
      </DirectionProvider>
      <div aria-hidden className="relative h-9 text-center text-xs tabular-nums text-secondary">
        {stops.map((stop) => {
          const inset = ((stop - COMPACT_AT_MIN) / (COMPACT_AT_MAX - COMPACT_AT_MIN)) * 100
          const text = compactNumber.format(stop)

          if (stop === COMPACT_AT_MIN)
            return (
              <span key={stop} className="absolute start-0">
                {text}
              </span>
            )
          if (stop === COMPACT_AT_MAX)
            return (
              <span key={stop} className="absolute end-0">
                {text}
              </span>
            )

          return (
            <span
              key={stop}
              className="absolute -translate-x-1/2 rtl:translate-x-1/2"
              style={{ insetInlineStart: `${inset}%` }}
            >
              {text}
              {stop === defaultLimit && <span className="block">{t('Default')}</span>}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export function AutoCompactionSection({
  teamId,
  userId,
  inConversation = false,
  model,
  modelLimit,
}: {
  teamId: string
  userId: string
  inConversation?: boolean
  model?: string
  modelLimit?: number
}) {
  const membersQuery = useQuery(teamMembersQuery(teamId), queryClient)
  const { data: members } = membersQuery
  const admin = members?.some(
    (member) => member.id === userId && !member.removedAt && member.role === 'ADMINISTRATOR',
  )
  const query = autoCompactionQuery(teamId, userId, model)
  const settingsQuery = useQuery({ ...query, enabled: admin === true }, queryClient)
  const { data: settings } = settingsQuery
  const [draft, setDraft] = useState<number | undefined>(undefined)
  const mutation = useMutation(
    {
      mutationFn: async (patch: AutoCompactionPatch) => {
        const saved = parseAutoCompaction(
          await window.api.mexericaSaveAutoCompaction(teamId, patch),
        )

        if (!saved) throw new Error('Invalid automatic compaction settings')

        return saved
      },
      onSuccess: (saved) => {
        // A save does not name a price step: keep the one read for this model.
        queryClient.setQueryData(query.queryKey, (old) => ({ ...old, ...saved }))
        void queryClient.invalidateQueries({ queryKey: queryKeys.autoCompaction(teamId, userId) })
        setDraft(undefined)
      },
      onError: () => toast.error(t('Could not save')),
    },
    queryClient,
  )

  if (!admin || !settings) {
    if (!inConversation) return null
    const failure = membersQuery.isError
      ? membersQuery
      : settingsQuery.isError
        ? settingsQuery
        : null

    return (
      <AiSettingsPart title={t('Team settings')}>
        {failure ? (
          <Button size="sm" variant="secondary" onClick={() => void failure.refetch()}>
            {t('Try again')}
          </Button>
        ) : (
          <p className="text-xs text-secondary" role="status">
            {membersQuery.isPending || (admin && settingsQuery.isPending)
              ? t('Loading…')
              : admin
                ? t('Not available on this server')
                : t('Only a team administrator can change this.')}
          </p>
        )}
      </AiSettingsPart>
    )
  }
  const saving = mutation.isPending
  const value = draft ?? settings.compactAtTokens
  // On the default, saving the value already shown (300K) is still a choice.
  const changed =
    draft !== undefined && (settings.automatic === true || draft !== settings.compactAtTokens)
  // Switched off, nothing is summarized: say nothing about when.
  const automatic = settings.enabled && settings.automatic === true && draft === undefined
  const { priceStep } = settings
  // Every step depends on the window: promise nothing until it is known.
  const reaches = priceStep && modelLimit !== undefined && modelLimit >= priceStep.minWindow
  const step = inConversation && automatic && reaches ? priceStep : undefined

  return (
    <AiSettingsPart
      title={inConversation ? t('Team settings') : t('Automatic conversation summaries')}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <p className="text-xs text-secondary">
            {inConversation && (
              <strong className="mb-1 block text-main" role="status">
                {settings.enabled ? t('On') : t('Off')}
              </strong>
            )}
            {t(
              'After a reply, compatible AI can summarize long conversations without deleting messages. Models with less space follow their own limits.',
            )}
          </p>
          <Switch
            checked={settings.enabled}
            disabled={saving}
            label={t('Automatic conversation summaries')}
            onChange={(enabled) => mutation.mutate({ enabled })}
          />
        </div>
        <ConversationLimit
          value={value}
          disabled={!settings.enabled || saving}
          onChange={setDraft}
        />
        {automatic && !inConversation && (
          <p className="text-xs text-secondary">
            {t(
              'On the default, a model that charges more for long conversations is summarized before the higher price starts. A limit you save applies to every model.',
            )}
          </p>
        )}
        {step && (
          <p className="text-xs text-secondary" role="status">
            {t(
              'From about {above} tokens, this model charges more for each token. On the default, its conversations are summarized at {at} tokens.',
              {
                above: step.above.toLocaleString(locale),
                at: step.compactAt.toLocaleString(locale),
              },
            )}
          </p>
        )}
        {inConversation && modelLimit !== undefined && (step?.compactAt ?? value) >= modelLimit && (
          <p className="text-xs text-secondary" role="status">
            {t('This model follows its own limit of {limit} tokens.', {
              limit: modelLimit.toLocaleString(locale),
            })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!settings.enabled || !changed || saving}
            onClick={() => mutation.mutate({ compactAtTokens: value })}
          >
            {saving ? t('Saving…') : t('Save')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={
              saving ||
              (settings.enabled && !changed && (settings.automatic ?? value === defaultLimit))
            }
            onClick={() =>
              mutation.mutate(
                // An older server rejects `null`.
                settings.automatic === undefined
                  ? DEFAULT_AUTO_COMPACTION
                  : { enabled: true, compactAtTokens: null },
              )
            }
          >
            {t('Restore default ({value})', { value: compactNumber.format(defaultLimit) })}
          </Button>
        </div>
      </div>
    </AiSettingsPart>
  )
}
