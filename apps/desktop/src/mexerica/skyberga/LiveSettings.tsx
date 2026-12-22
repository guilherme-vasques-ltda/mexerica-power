import clsx from 'clsx'
import { AudioLines } from 'lucide-react'
import { useState } from 'react'

import {
  isLiveCredentialSource,
  isLiveProvider,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { locale } from '../../i18n/index.ts'
import { requestSettingsSection } from '../settings-link/openSettings'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { LIVE_AVAILABILITY } from './copy.live.ts'
import { sky } from './copy.ts'
import { liveOptions } from './live-options.ts'
import {
  fitChoice,
  LIVE_KEY_SOURCE,
  liveChoiceOf,
  liveConfigOf,
  liveKeySaved,
  liveStatus,
  NO_LIVE_CHOICE,
} from './live-settings.ts'
import { LearnMore } from './LearnMore'
import { Choice } from './LiveChoice'
import { LiveCostCap } from './LiveCostCap'
import { LiveConsent, LiveKey } from './LiveSettingsParts'
import { LiveVoiceConnection } from './LiveVoiceConnection'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'
import type { LiveChoice, LiveKeySource } from './live-settings.ts'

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
  voiceRevision,
  disabled,
  onSave,
  onAskKey,
}: {
  settings: SkybergaSettingsState
  voiceRevision: number
  disabled: boolean
  onSave: (patch: SkybergaSettingsPatch) => void
  /** Opens main's key window for that source. Resolves when it closes: true if a key was saved. */
  onAskKey: (source: LiveKeySource) => Promise<boolean>
}) {
  // What was chosen before there is a whole config. Once main holds one, the page shows that.
  const [draft, setDraft] = useState<LiveChoice>(NO_LIVE_CHOICE)
  const [editingFrom, setEditingFrom] = useState<string | null>(null)
  const saved = settings.liveConfig ?? null
  const savedKey = saved ? JSON.stringify(saved) : null
  const editing = savedKey !== null && savedKey === editingFrom
  const choice = saved && !editing ? liveChoiceOf(saved) : draft
  const committed = editing ? null : saved
  const status = liveStatus({ ...settings, liveConfig: committed }, choice, sky)
  const availability = LIVE_AVAILABILITY[locale]
  const { provider, credentialSource, voiceEnabled, videoEnabled } = choice
  const connection = settings.openaiLiveVoiceConnection
  const {
    offerVoiceConnection,
    canUseVoiceConnection,
    openaiCredentials,
    ownKeyOnly,
    voiceOnly,
    providers,
    credentials,
  } = liveOptions(connection, choice)

  function choose(change: Partial<LiveChoice>) {
    const next = fitChoice({ ...choice, ...change }, offerVoiceConnection)
    const config = liveConfigOf(next)

    setDraft(next)
    setEditingFrom(config ? null : savedKey)
    // A whole config is saved at once, always without permission: that is asked for after.
    if (config)
      onSave(
        config.credentialSource === 'voice_connection'
          ? { liveConfig: config }
          : { liveConfig: config, liveConsent: false },
      )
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
            ) : committed ? (
              status.line
            ) : (
              <span>
                <strong className="block font-semibold text-main">{availability.setup}</strong>{' '}
                <span className="font-normal">{status.line}</span>
              </span>
            )}
          </p>
          <Choice
            label={sky('Live provider')}
            name="provider"
            options={providers}
            value={provider}
            disabled={disabled}
            onChoose={(next) => {
              if (!isLiveProvider(next) || next === provider) return
              const chooseSource =
                (offerVoiceConnection && next === 'openai_live') ||
                credentialSource === 'voice_connection'

              choose({
                provider: next,
                ...(chooseSource && { credentialSource: null }),
              })
            }}
          />
          {ownKeyOnly ? (
            <p data-live-own-key-only className="text-[12px] text-tertiary">
              {sky('Only with your own key.')}
            </p>
          ) : (
            <Choice
              label={sky(openaiCredentials ? 'Choose how to connect' : 'Live credential')}
              name="credential"
              options={credentials}
              value={credentialSource}
              disabled={disabled}
              onChoose={(next) => {
                if (!isLiveCredentialSource(next) || credentialSource === next) return
                if (next === 'voice_connection' && (!openaiCredentials || !canUseVoiceConnection))
                  return
                choose({ credentialSource: next })
              }}
            />
          )}
          {openaiCredentials && (
            <LiveVoiceConnection
              connection={connection}
              onOpenVoice={() => requestSettingsSection('account.voice')}
              disabled={disabled}
            />
          )}
          {editing && (
            <Button size="xs" variant="ghost" onClick={() => setEditingFrom(null)}>
              {sky('Cancel')}
            </Button>
          )}
          {credentialSource === 'byok' && (
            <LiveKey
              source={provider ? LIVE_KEY_SOURCE[provider] : null}
              saved={provider !== null && liveKeySaved(settings, provider)}
              disabled={disabled}
              onAskKey={onAskKey}
            />
          )}
          <LearnMore>
            <p role="note">
              {sky('No silent switching.')}{' '}
              {sky(
                'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.',
              )}
            </p>
          </LearnMore>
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
                voiceOnly ||
                provider === 'gemini_duplex' ||
                (committed !== null && voiceEnabled && !videoEnabled)
              }
              label={sky('Voice|live')}
              onChange={(next) => choose({ voiceEnabled: next })}
            />
          }
        />
        <SettingsRow
          label={sky('Screen|live')}
          description={sky(
            openaiCredentials
              ? 'This model does not share your screen.'
              : 'Your screen goes at up to 1 frame per second, only when it changes.',
          )}
          muted={disabled}
          control={
            <Switch
              checked={videoEnabled}
              disabled={
                disabled || voiceOnly || (committed !== null && videoEnabled && !voiceEnabled)
              }
              label={sky('Screen|live')}
              onChange={(next) => choose({ videoEnabled: next })}
            />
          }
        >
          {!voiceOnly && committed !== null && voiceEnabled !== videoEnabled && (
            <p data-live-one-medium className="text-[12px] text-tertiary">
              {sky('At least one of the two stays on.')}
            </p>
          )}
        </SettingsRow>
        <LiveConsent
          config={committed}
          consent={committed !== null && settings.liveConsent === true}
          disabled={disabled}
          connection={connection}
          voiceRevision={voiceRevision}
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
