import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { VoiceField, voiceFields } from './blocks/BotVoiceFields'
import { reserveError } from './blocks/reserve-editor-helpers'
import { voiceModelProvider } from '../../../shared/mexerica/voice/model-catalog'
import {
  modelChoiceHeld,
  offeredModel,
  saveModelSelection,
  VOICE_MODEL_CHANGED,
} from './model-selection'
import { stopVoiceSample } from './preview-turn'
import { voiceModelProviderName } from './providers'
import { speechModelLabel, voiceLabel } from './speech-voices'
import { useModelSelection } from './use-model-selection'
import { voiceKey } from './use-voice'
import { clearAccountReserveOnPrimaryChange } from './use-voice-reserve'
import { ProviderVoiceNotice, VoiceSampleButton } from './VoiceSample'
import { currentVoiceToTextAccount } from './voice-to-text'

import type { VoiceCapabilities } from './contract'
import type {
  VoiceModel,
  VoiceModelFunction,
  VoiceModelProvider,
} from '../../../shared/mexerica/voice/model-catalog'
import type { ModelKey, ModelSelection } from './model-selection'
import type { ReactNode } from 'react'

const modelValue = (model: string | null) => (model === null ? 'fixed' : `model:${model}`)
const modelName = (model: string | null) =>
  model === null ? t('Default') : speechModelLabel(model)

export function VoiceModelSettings({
  userId,
  area,
  voice,
  keys,
  legacyProvider,
  legacyModel,
  standard,
  selectLegacy,
  legacyDetails,
  showSample,
  providerNote,
}: {
  userId: string
  area: VoiceModelFunction
  voice: VoiceCapabilities | null | undefined
  keys: ModelKey[] | undefined
  legacyProvider?: VoiceModelProvider
  legacyModel?: string
  standard: string
  selectLegacy: (provider?: VoiceModelProvider) => void
  legacyDetails?: ReactNode
  showSample?: boolean
  providerNote?: (provider: VoiceModelProvider) => string | undefined
}) {
  const account = currentVoiceToTextAccount(userId)
  const chosen = useModelSelection(account, area)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const models = voice?.modelCatalog?.[area] ?? []
  const provider = chosen?.provider ?? legacyProvider
  const legacyProviders = area === 'tts' ? (voice?.tts ?? []) : (voice?.stt ?? [])
  const services = [
    ...new Set([
      ...models.map((model) => model.provider),
      ...legacyProviders,
      ...(provider ? [provider] : []),
    ]),
  ]
  const direct = useQuery(
    {
      queryKey: [...voiceKey(userId), 'speech-voices'],
      queryFn: () => window.api.mexericaSpeechVoices(),
      enabled:
        area === 'tts' &&
        (models.some((model) => model.accountVoices) ||
          voice?.speechVoices.some((entry) => entry === legacyProvider) === true),
    },
    queryClient,
  )
  const directOffer = provider === 'elevenlabs' ? direct.data?.elevenlabs : undefined
  const legacyOffer = Object.entries(direct.data ?? {}).find(([id]) => id === legacyProvider)?.[1]
  const shownLegacyModel = area === 'tts' ? legacyOffer?.chosen.model : legacyModel
  const shownModels = models.filter((model) => model.provider === provider)
  const model = chosen
    ? (offeredModel(area, voice?.modelCatalog, chosen) ??
      shownModels.find((entry) => entry.model === chosen.model))
    : shownModels.find((entry) => entry.model === shownLegacyModel)
  const voicesFor = (entry: VoiceModel) => [
    ...new Set([
      ...(entry.voices ?? []),
      ...(entry.accountVoices && entry.provider === 'elevenlabs'
        ? (direct.data?.elevenlabs?.voices ?? [])
        : []),
    ]),
  ]
  const voices = model ? voicesFor(model) : []
  const pickedVoice = chosen?.voice ?? legacyOffer?.chosen.voice
  const keyFor = (id: VoiceModelProvider) => keys?.find((key) => key.provider === id)
  const wasRemoved =
    chosen && (!model || (area === 'tts' && pickedVoice && !voices.includes(pickedVoice)))
  const blocked = chosen && modelChoiceHeld(area, voice?.modelCatalog, chosen, keys)
  const note = provider && providerNote?.(provider)
  const end =
    model?.availableUntil ??
    (shownModels.every((entry) => entry.availableUntil === shownModels[0]?.availableUntil)
      ? shownModels[0]?.availableUntil
      : undefined)
  const save = (next: ModelSelection | null, nextLegacy?: VoiceModelProvider) => {
    if (!account || saving.current) return
    const finish = () => {
      if (currentVoiceToTextAccount(userId) !== account) return
      stopVoiceSample()
      if (!next) selectLegacy(nextLegacy)
      saveModelSelection(account, area, next)
      window.dispatchEvent(new Event(VOICE_MODEL_CHANGED))
    }
    const reserveArea = area === 'tts' ? 'readAloud' : 'dictation'

    if ((next?.provider ?? nextLegacy) === provider || !voice?.reserve?.[reserveArea])
      return finish()
    saving.current = true
    setBusy(true)
    void clearAccountReserveOnPrimaryChange(userId, reserveArea)
      .then(finish)
      .catch(reserveError)
      .finally(() => {
        saving.current = false
        setBusy(false)
      })
  }
  const pickModel = (entry: VoiceModel) => {
    const next = { provider: entry.provider, model: entry.model }

    if (area === 'stt') return save(next)
    const offered = voicesFor(entry)
    const name = pickedVoice && offered.includes(pickedVoice) ? pickedVoice : offered[0]

    if (name) save({ ...next, voice: name })
  }
  const providerStatus = (id: VoiceModelProvider) =>
    keyFor(id)?.status === 'ok' ||
    (!models.some((entry) => entry.provider === id) &&
      !legacyProviders.some((entry) => entry === id))
      ? undefined
      : keys === undefined
        ? t('Loading your saved keys…')
        : keyFor(id)
          ? t('Reconnect needed')
          : t('Needs connecting')

  return (
    <div className="@container space-y-3">
      <div className={voiceFields}>
        <VoiceField
          label={t('Connection')}
          value={provider ?? ''}
          disabled={busy}
          options={[
            { value: '', label: standard },
            ...services.map((id) => {
              const providerModels = models.filter((entry) => entry.provider === id)
              const available = providerModels.length
                ? providerModels.some((entry) => area === 'stt' || voicesFor(entry).length > 0)
                : legacyProviders.some((entry) => entry === id)
              const status = providerStatus(id) ?? (!available ? t('Not available') : undefined)
              const name = voiceModelProviderName(id)

              return {
                value: id,
                label: status ? `${name} · ${status}` : name,
                disabled: !available || (!providerModels.length && Boolean(status)),
              }
            }),
          ]}
          pick={(value) => {
            const id = voiceModelProvider(value)
            const entry = models.find(
              (entry) => entry.provider === id && (area === 'stt' || voicesFor(entry).length > 0),
            )

            if (entry) pickModel(entry)
            else if (!models.some((model) => model.provider === id)) save(null, id)
          }}
        />
        {model && shownModels.length === 1 ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-primary">{t('Model')}</span>
            <p className="flex min-h-9 items-center break-all text-[13px] text-primary">
              {modelName(model.model)}
            </p>
          </div>
        ) : (
          provider &&
          (shownModels.length > 0 || chosen) && (
            <VoiceField
              label={t('Model')}
              value={model ? modelValue(model.model) : chosen ? modelValue(chosen.model) : ''}
              disabled={busy}
              options={[
                ...(!chosen && !model
                  ? [{ value: '', label: t('Not reported'), disabled: true }]
                  : []),
                ...(chosen && !model
                  ? [
                      {
                        value: modelValue(chosen.model),
                        label: modelName(chosen.model),
                        disabled: true,
                      },
                    ]
                  : []),
                ...shownModels.map((entry) => ({
                  value: modelValue(entry.model),
                  label: modelName(entry.model),
                  disabled: area === 'tts' && !voicesFor(entry).length,
                })),
              ]}
              pick={(value) => {
                const next = shownModels.find((entry) => modelValue(entry.model) === value)

                if (next) pickModel(next)
              }}
            />
          )
        )}
        {area === 'tts' && provider && (voices.length > 0 || chosen?.voice) && (
          <VoiceField
            label={t('Voice')}
            value={pickedVoice ?? ''}
            disabled={busy}
            options={[
              ...(pickedVoice && !voices.includes(pickedVoice)
                ? [
                    {
                      value: pickedVoice,
                      label: voiceLabel(pickedVoice, directOffer?.labels),
                      disabled: true,
                    },
                  ]
                : []),
              ...voices.map((name) => ({
                value: name,
                label: voiceLabel(name, directOffer?.labels),
              })),
            ]}
            pick={(voice) => {
              if (model) save({ provider, model: model.model, voice })
            }}
          />
        )}
      </div>
      {provider && providerStatus(provider) && (
        <p role="status" className="text-[12px] text-warning">
          {providerStatus(provider)}
        </p>
      )}
      {(wasRemoved || blocked === 'voice_choice_invalid') && (
        <p role="status" className="text-[12px] text-warning">
          {t('This model or voice is not offered. Pick another one.')}
        </p>
      )}
      {area === 'tts' && model?.accountVoices && direct.isError && (
        <p role="status" className="text-[12px] text-warning">
          {t('Could not load the voices')}
        </p>
      )}
      {area === 'tts' && provider && !wasRemoved && <ProviderVoiceNotice provider={provider} />}
      {!wasRemoved && (provider === 'openrouter' || provider === 'vercel') ? (
        <p className="text-[12px] text-secondary">
          {t(
            'Your {gateway} account pays. The service sends your input to the selected model’s provider.',
            {
              gateway: voiceModelProviderName(provider),
            },
          )}
        </p>
      ) : (
        note && !wasRemoved && <p className="text-[12px] text-secondary">{note}</p>
      )}
      {end && (
        <p className="text-[12px] text-warning">
          {t('Available until {time}.', {
            time: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
              new Date(end),
            ),
          })}
        </p>
      )}
      {showSample &&
        area === 'tts' &&
        provider &&
        account &&
        !busy &&
        !blocked &&
        model &&
        pickedVoice &&
        voices.includes(pickedVoice) &&
        keyFor(provider)?.status === 'ok' && (
          <div className="flex flex-wrap items-center gap-3">
            <VoiceSampleButton
              provider={provider}
              choice={{ model: model.model, voice: pickedVoice }}
              account={account}
            />
            <p className="text-[12px] text-secondary">
              {t('The preview is a short sentence in this voice, billed to your key.')}
            </p>
          </div>
        )}
      {!chosen && legacyDetails}
    </div>
  )
}
