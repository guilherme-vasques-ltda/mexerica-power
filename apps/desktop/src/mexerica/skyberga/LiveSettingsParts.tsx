import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { LearnMore } from './LearnMore'
import { mayTrainOnKey } from './live-settings.ts'

import type { SkyKey } from './copy.ts'
import type { LiveConfig } from './live-bridge.ts'
import type { LiveKeySource } from './live-settings.ts'
import type { VoiceConnection } from './LiveVoiceConnection'

const KEY_COPY: Record<LiveKeySource, { title: SkyKey; add: SkyKey; replace: SkyKey }> = {
  gemini_live: {
    title: 'Gemini key',
    add: 'Add the Gemini key',
    replace: 'Replace the Gemini key',
  },
  openai_realtime: {
    title: 'OpenAI key',
    add: 'Add the OpenAI key',
    replace: 'Replace the OpenAI key',
  },
}

/**
 * The person's own key for the chosen Live provider, of which this page knows one thing:
 * whether the Keychain holds it. There is no field for it here. The button asks main to open
 * its own window, the key is typed there, and it never passes through this page.
 */
export function LiveKey({
  source,
  saved,
  disabled,
  onAskKey,
}: {
  /** Null while no provider is chosen: there is no key to speak of yet. */
  source: LiveKeySource | null
  saved: boolean
  disabled: boolean
  onAskKey: (source: LiveKeySource) => Promise<boolean>
}) {
  const [asking, setAsking] = useState(false)

  if (source === null)
    return (
      <p data-live-key="none" className="text-[12px] text-tertiary">
        {sky('Choose the provider to see its key.')}
      </p>
    )
  const copy = KEY_COPY[source]

  async function ask(of: LiveKeySource) {
    setAsking(true)
    await onAskKey(of).catch(() => false)
    setAsking(false)
  }

  return (
    <div
      data-live-key={source}
      className="space-y-1.5 rounded-lg border border-line-control bg-surface-sunken p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-[12px]">
          <p className="font-semibold text-main">{sky(copy.title)}</p>
          <p data-live-key-status={saved ? 'saved' : 'missing'} className="mt-0.5 text-tertiary">
            {sky(saved ? 'Saved in the macOS Keychain. It is never shown again.' : 'No key saved.')}
          </p>
        </div>
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled || asking}
          aria-label={sky(saved ? copy.replace : copy.add)}
          onClick={() => void ask(source)}
        >
          {sky(saved ? 'Replace' : 'Add key')}
        </Button>
      </div>
      {asking ? (
        <p role="status" className="text-[12px] text-tertiary">
          {sky('Type the key in the Mexerica window that opened.')}
        </p>
      ) : (
        <LearnMore>
          <p>
            {sky(
              'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.',
            )}
          </p>
        </LearnMore>
      )}
    </div>
  )
}

/**
 * The switch that lets Live start, apart from every other permission. Choosing what goes live turns
 * it on, and one click turns it off or on again. It stands for the config main holds, alone.
 */
export function LiveConsent({
  config,
  consent,
  disabled,
  connection,
  onChange,
}: {
  /** The config main holds. Null while the person has not chosen all of it. */
  config: LiveConfig | null
  consent: boolean
  disabled: boolean
  connection: VoiceConnection
  onChange: (consent: boolean) => void
}) {
  const available = config?.credentialSource !== 'voice_connection' || connection === 'available'
  const label = sky('Allow Live mode')

  return (
    <SettingsRow
      label={label}
      description={sky(
        config
          ? 'Choosing above already allows it. Turn it off to keep Live from starting. The permission for Jev does not count here.'
          : 'Choose the provider, the credential and what goes live first.',
      )}
      muted={disabled}
      control={
        <Switch
          checked={consent}
          disabled={disabled || config === null || (!consent && !available)}
          label={label}
          onChange={onChange}
        />
      }
    >
      {config !== null && mayTrainOnKey(config) && (
        <div
          data-live-free-key
          className="space-y-1.5 rounded-md border border-status-warning/40 bg-status-warning/10 p-2.5"
        >
          <p className="text-[12px] font-semibold text-status-warning">
            {sky(
              'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.',
            )}
          </p>
          <p className="text-[12px] text-secondary">
            {sky(
              'Use a key from a Google project with billing turned on to keep it out of training.',
            )}
          </p>
        </div>
      )}
    </SettingsRow>
  )
}
