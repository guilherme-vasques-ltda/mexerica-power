import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { AudioLines, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import {
  isLiveCredentialSource,
  isLiveProvider,
  LIVE_BYOK_ONLY,
  LIVE_CREDENTIAL_SOURCES,
  LIVE_PROVIDERS,
  LIVE_VOICE_ONLY,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import { Switch } from '../../components/ui/Switch'
import { locale } from '../../i18n/index.ts'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { LIVE_AVAILABILITY } from './copy.live.ts'
import { sky } from './copy.ts'
import {
  fitChoice,
  LIVE_KEY_SOURCE,
  liveChoiceOf,
  liveConfigOf,
  liveKeySaved,
  liveStatus,
  NO_LIVE_CHOICE,
} from './live-settings.ts'
import { LIVE_CREDENTIAL_COPY, LIVE_PROVIDER_COPY } from './live-view.ts'
import { LiveCostCap } from './LiveCostCap'
import { LiveConsent, LiveKey } from './LiveSettingsParts'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { LiveChoice, LiveKeySource } from './live-settings.ts'

const OPTION =
  'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 outline-none transition-colors ' +
  'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60'

/** One explicit choice among a closed list. Nothing is chosen until the person chooses. */
function Choice<T extends string>({
  label,
  name,
  options,
  value,
  disabled,
  onChoose,
}: {
  label: SkyKey
  name: string
  options: readonly { value: T; title: SkyKey; text: SkyKey }[]
  value: T | null
  disabled: boolean
  onChoose: (value: string) => void
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-[12px] font-semibold text-secondary">{sky(label)}</p>
      <RadioGroup
        // Base UI wants a string: the empty one is "nothing chosen", and matches no option.
        value={value ?? ''}
        disabled={disabled}
        aria-label={sky(label)}
        onValueChange={(next: string) => onChoose(next)}
        className="grid gap-2 sm:grid-cols-2"
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            {...{ [`data-live-${name}`]: option.value }}
            className={clsx(
              OPTION,
              option.value === value
                ? 'border-action-primary bg-state-selected'
                : 'border-line-control',
            )}
          >
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-main">{sky(option.title)}</span>
              <span className="mt-0.5 block text-[12px] text-tertiary">{sky(option.text)}</span>
            </span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  )
}

const PROVIDERS = LIVE_PROVIDERS.map((value) => ({
  value,
  title: LIVE_PROVIDER_COPY[value].name,
  text: LIVE_PROVIDER_COPY[value].text,
}))
const CREDENTIALS = LIVE_CREDENTIAL_SOURCES.map((value) => ({
  value,
  title: LIVE_CREDENTIAL_COPY[value].name,
  text: LIVE_CREDENTIAL_COPY[value].text,
}))
const TONES = {
  success: 'text-status-success',
  warning: 'text-status-warning',
  neutral: 'text-secondary',
}

/**
 * Live mode in Settings: one provider, one credential, and what goes live, each chosen by the
 * person and by nobody else. Until all of it is chosen there is no config, and nothing is
 * saved. Every change of a saved config takes the Live permission back in the same request:
 * the permission covers exactly what was on screen when it was given. No key is typed here.
 */
export function LiveSettings({
  settings,
  disabled,
  onSave,
  onAskKey,
}: {
  settings: SkybergaSettingsState
  disabled: boolean
  onSave: (patch: SkybergaSettingsPatch) => void
  /** Opens main's key window for that source. Resolves when it closes: true if a key was saved. */
  onAskKey: (source: LiveKeySource) => Promise<boolean>
}) {
  // What was chosen before there is a whole config. Once main holds one, the page shows that.
  const [draft, setDraft] = useState<LiveChoice>(NO_LIVE_CHOICE)
  const saved = settings.liveConfig ?? null
  const choice = saved ? liveChoiceOf(saved) : draft
  const status = liveStatus(settings, choice, sky)
  const availability = LIVE_AVAILABILITY[locale]
  const { provider, credentialSource, voiceEnabled, videoEnabled } = choice
  const ownKeyOnly = provider !== null && LIVE_BYOK_ONLY.includes(provider)
  const voiceOnly = provider !== null && LIVE_VOICE_ONLY.includes(provider)

  function choose(change: Partial<LiveChoice>) {
    const next = fitChoice({ ...choice, ...change })
    const config = liveConfigOf(next)

    setDraft(next)
    // A whole config is saved at once, always without permission: that is asked for after.
    if (config) onSave({ liveConfig: config, liveConsent: false })
  }

  return (
    <>
      <SettingsCard
        title={sky('Live mode')}
        footer={sky(
          'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.',
        )}
      >
        <div className="space-y-3 px-4 py-3">
          <p
            role="status"
            data-live-ready={!disabled && status.ready}
            className={clsx(
              'flex items-start gap-1.5 text-[12.5px] font-semibold',
              TONES[disabled ? 'neutral' : status.tone],
            )}
          >
            <AudioLines aria-hidden size={15} className="mt-0.5 shrink-0" />
            {disabled ? (
              availability.off
            ) : saved ? (
              status.line
            ) : (
              <span>
                <strong className="block font-semibold text-main">{availability.setup}</strong>{' '}
                <span className="font-normal">{status.line}</span>
              </span>
            )}
          </p>
          <Choice
            label="Live provider"
            name="provider"
            options={PROVIDERS}
            value={provider}
            disabled={disabled}
            onChoose={(next) => {
              if (isLiveProvider(next)) choose({ provider: next })
            }}
          />
          {ownKeyOnly ? (
            <p data-live-own-key-only className="text-[12px] text-tertiary">
              {sky('Only with your own key.')}
            </p>
          ) : (
            <Choice
              label="Live credential"
              name="credential"
              options={CREDENTIALS}
              value={credentialSource}
              disabled={disabled}
              onChoose={(next) => {
                if (isLiveCredentialSource(next)) choose({ credentialSource: next })
              }}
            />
          )}
          {credentialSource === 'byok' && (
            <LiveKey
              source={provider ? LIVE_KEY_SOURCE[provider] : null}
              saved={provider !== null && liveKeySaved(settings, provider)}
              disabled={disabled}
              onAskKey={onAskKey}
            />
          )}
          <p
            role="note"
            className="flex gap-2 rounded-lg border border-status-warning/40 bg-status-warning/10 p-3 text-[12px] leading-[17px] text-secondary"
          >
            <TriangleAlert aria-hidden size={15} className="mt-0.5 shrink-0 text-status-warning" />
            <span>
              <strong className="font-bold text-main">{sky('No silent switching.')}</strong>{' '}
              {sky(
                'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.',
              )}
            </span>
          </p>
        </div>
        <SettingsRow
          label={sky('Voice|live')}
          description={sky(
            'Your microphone goes live while Live mode is on, and the answer is spoken.',
          )}
          muted={disabled}
          control={
            <Switch
              checked={voiceEnabled}
              // The last medium left on stays on: a config with nothing live is not a config.
              disabled={
                disabled ||
                provider === 'gemini_duplex' ||
                (saved !== null && voiceEnabled && !videoEnabled)
              }
              label={sky('Voice|live')}
              onChange={(next) => choose({ voiceEnabled: next })}
            />
          }
        />
        <SettingsRow
          label={sky('Screen|live')}
          description={sky('Your screen goes at up to 1 frame per second, only when it changes.')}
          muted={disabled}
          control={
            <Switch
              checked={videoEnabled}
              disabled={disabled || voiceOnly || (saved !== null && videoEnabled && !voiceEnabled)}
              label={sky('Screen|live')}
              onChange={(next) => choose({ videoEnabled: next })}
            />
          }
        >
          {saved !== null && voiceEnabled !== videoEnabled && (
            <p data-live-one-medium className="text-[12px] text-tertiary">
              {sky('At least one of the two stays on.')}
            </p>
          )}
        </SettingsRow>
        <LiveConsent
          config={saved}
          consent={settings.liveConsent === true}
          disabled={disabled}
          onChange={(liveConsent) =>
            onSave(
              liveConsent && saved
                ? { liveConsent: true, liveConsentFor: saved }
                : { liveConsent: false },
            )
          }
        />
      </SettingsCard>
      <LiveCostCap settings={settings} disabled={disabled} onSave={onSave} />
    </>
  )
}
