import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { readProvider } from '../../../../shared/mexerica/voice/bot-voice-areas'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { controlsFor } from '../bot-voice-area-offer'
import { speechModelLabel, voiceLabel } from '../speech-voices'
import { voiceKey } from '../use-voice'
import { saveAccountReserve, useAccountReserve } from '../use-voice-reserve'

import { advertisedRead, service } from './bot-voice-options'
import { useBotAreaPreview } from './BotAreaPreview'
import {
  ChoiceUnavailable,
  VoiceField,
  voiceFields,
  VoiceModelPanel,
  VoiceTuning,
} from './BotVoiceFields'
import { reserveNotice, useReserveSubmit } from './reserve-editor-helpers'
import { ReserveNotice } from './ReserveNotice'

import type {
  CloudRead,
  ReadReserveChange,
  ReadReserveView,
} from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { VoiceReserve } from '../../../../shared/mexerica/voice/voice-reserve'
import type { BotVoiceAreasOffer } from '../bot-voice-area-offer'
import type { VoiceCapabilities, VoiceProvider } from '../contract'
import type { SpeechVoiceOffer } from '../speech-voices'
import type { ReactNode } from 'react'

export type ReadReserveTarget = {
  saved: ReadReserveView | null
  hasSaved: boolean
  primaryPending?: boolean
  bots?: string
  save: (change: ReadReserveChange) => Promise<void>
}

export function ReadReserveEditor({
  primary,
  offer,
  tuning,
  target,
  catalogs,
  busy,
  primaryVoice,
}: {
  primary?: CloudRead['provider']
  offer: NonNullable<VoiceReserve['readAloud']>
  tuning?: BotVoiceAreasOffer
  target: ReadReserveTarget
  catalogs: Partial<Record<VoiceProvider, SpeechVoiceOffer>>
  busy?: boolean
  primaryVoice?: ReactNode
}) {
  const [draft, update] = useState<CloudRead>()
  const [confirm, setConfirm] = useState<CloudRead>()
  const operation = useReserveSubmit<'readAloud'>(target.save)
  const pending = busy || operation.busy
  const saved = target.saved
  const alternate = draft ?? saved?.choice
  const catalog = alternate && catalogs[alternate.provider]
  const available =
    primary && offer.primary.includes(primary)
      ? offer.secondary.filter((provider) => provider !== primary && Boolean(catalogs[provider]))
      : []
  const playable =
    alternate &&
    available.includes(alternate.provider) &&
    catalog &&
    catalog.voices.includes(alternate.voice) &&
    (catalog.models.length > 0
      ? alternate.model !== null && catalog.models.includes(alternate.model)
      : alternate.model === null)
  const sample = useBotAreaPreview(
    {
      kind: 'readAloud',
      choice:
        playable && alternate ? (tuning ? advertisedRead(tuning, alternate) : alternate) : null,
    },
    null,
  )
  const controls =
    alternate && tuning && controlsFor(tuning.tuning.readAloud, alternate.provider, alternate.model)
  const notice =
    primary &&
    alternate &&
    reserveNotice('readAloud', service(primary).label, service(alternate.provider).label)
  const accepted =
    playable &&
    primary &&
    saved?.active &&
    saved.primaryProvider === primary &&
    saved.noticeVersion === 1 &&
    !draft

  if (!available.length && !target.hasSaved)
    return primaryVoice ? <div className={voiceFields}>{primaryVoice}</div> : null

  return (
    <section className="space-y-3">
      <div className={voiceFields}>
        {primaryVoice}
        <VoiceField
          label={t('Reserve (optional)')}
          value={alternate?.provider ?? ''}
          options={[
            { value: '', label: target.hasSaved && !saved ? t('Choose') : t('No reserve') },
            ...available.map(service),
            ...(alternate && !available.includes(alternate.provider)
              ? [{ ...service(alternate.provider), disabled: true }]
              : []),
          ]}
          pick={(value) => {
            const provider = readProvider(value)
            const choice = provider && catalogs[provider]?.chosen

            update(provider && choice ? { provider, ...choice } : undefined)
            if (!value && target.hasSaved) operation.submit(null)
          }}
          disabled={pending}
        />
        {alternate &&
          catalog &&
          available.includes(alternate.provider) &&
          catalog.models.length > 0 && (
            <VoiceField
              label={t('Reserve model')}
              value={alternate.model ?? ''}
              options={catalog.models.map((model) => ({
                value: model,
                label: speechModelLabel(model),
              }))}
              pick={(model) =>
                update({ provider: alternate.provider, model, voice: alternate.voice })
              }
              disabled={pending}
            />
          )}
        {alternate && catalog && available.includes(alternate.provider) && (
          <VoiceField
            label={t('Reserve voice')}
            value={alternate.voice}
            options={catalog.voices.map((voice) => ({
              value: voice,
              label: voiceLabel(voice, catalog.labels),
            }))}
            pick={(voice) => update({ ...alternate, voice })}
            disabled={pending}
          />
        )}
      </div>
      {notice && <p className="text-[13px] text-secondary">{notice}</p>}
      {alternate && !playable && !pending && <ChoiceUnavailable />}
      {playable && alternate && (
        <div className="space-y-2">
          <VoiceModelPanel
            name={
              alternate.model
                ? speechModelLabel(alternate.model)
                : service(alternate.provider).label
            }
            preview={sample.button}
          >
            {controls && (
              <VoiceTuning
                controls={controls}
                tuning={alternate.tuning ?? {}}
                busy={pending}
                update={(next) => update({ ...alternate, tuning: next })}
              />
            )}
          </VoiceModelPanel>
          <p className="text-[12px] text-secondary">
            {t(
              'The preview is a short sentence in this voice, billed to your key and never stored.',
            )}
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {accepted && <p className="text-[12px] text-secondary">{t('Reserve is active')}</p>}
        {playable && primary && alternate && !accepted && (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || target.primaryPending}
            onClick={() => setConfirm(alternate)}
          >
            {t('Activate reserve')}
          </Button>
        )}
        {target.hasSaved && (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              update(undefined)
              operation.submit(null)
            }}
          >
            {t('Remove reserve')}
          </Button>
        )}
      </div>
      {target.primaryPending && (
        <p className="text-[12px] text-secondary">
          {t('Save the primary service before activating a reserve.')}
        </p>
      )}
      <ReserveNotice
        open={Boolean(confirm && primary && !target.primaryPending)}
        close={() => setConfirm(undefined)}
        confirm={() => {
          if (!primary || !confirm || target.primaryPending) return
          const choice = tuning ? advertisedRead(tuning, confirm) : confirm

          setConfirm(undefined)
          update(undefined)
          operation.submit({ primaryProvider: primary, choice, acceptedNoticeVersion: 1 })
        }}
        notices={
          confirm && primary
            ? [
                {
                  text: reserveNotice(
                    'readAloud',
                    service(primary).label,
                    service(confirm.provider).label,
                  ),
                  bots: target.bots,
                },
              ]
            : []
        }
      />
    </section>
  )
}

export function AccountReadReserve({
  userId,
  voice,
  primary,
  usable,
}: {
  userId: string
  voice: VoiceCapabilities
  primary: string
  usable: VoiceProvider[]
}) {
  const offer = voice.reserve?.readAloud
  const state = useAccountReserve(userId, 'readAloud', Boolean(offer))
  const query = useQuery(
    {
      queryKey: [...voiceKey(userId), 'speech-voices'],
      queryFn: () => window.api.mexericaSpeechVoices(),
      enabled: Boolean(offer && state.data && usable.length),
    },
    queryClient,
  )

  if (!offer || !state.data)
    return state.isError ? (
      <p role="status" className="text-[12px] text-warning">
        {t('Could not load the reserve service')}
      </p>
    ) : null
  const { value, revision } = state.data
  const catalogs = Object.fromEntries(
    Object.entries(query.data ?? {}).filter(([provider]) =>
      usable.some((name) => provider === name),
    ),
  )

  return (
    <ReadReserveEditor
      key={primary}
      primary={readProvider(primary)}
      offer={offer}
      tuning={voice.botVoiceAreas}
      catalogs={catalogs}
      target={{
        saved: value,
        hasSaved: Boolean(value),
        save: (next) => saveAccountReserve(userId, 'readAloud', next, revision),
      }}
    />
  )
}
