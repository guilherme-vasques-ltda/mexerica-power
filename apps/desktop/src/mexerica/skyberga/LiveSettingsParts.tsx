import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { LIVE_CREDENTIAL_COPY, LIVE_PROVIDER_COPY, liveMediaWords } from './live-view.ts'
import { mayTrainOnKey } from './live-settings.ts'

import type { SkyKey } from './copy.ts'
import type { LiveConfig } from './live-bridge.ts'
import type { LiveKeySource } from './live-settings.ts'

const KEY_COPY: Record<
  LiveKeySource,
  { title: SkyKey; add: SkyKey; replace: SkyKey; same: SkyKey }
> = {
  gemini_live: {
    title: 'Gemini key',
    add: 'Add the Gemini key',
    replace: 'Replace the Gemini key',
    same: 'This key is saved separately from the Gemini Decisions key.',
  },
  openai_realtime: {
    title: 'OpenAI key',
    add: 'Add the OpenAI key',
    replace: 'Replace the OpenAI key',
    same: 'This key is saved separately from the OpenAI Decisions key.',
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
          <p className="mt-0.5 text-tertiary">{sky(copy.same)}</p>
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
      <p role={asking ? 'status' : undefined} className="text-[12px] text-tertiary">
        {asking
          ? sky('Type the key in the Mexerica window that opened.')
          : sky(
              'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.',
            )}
      </p>
    </div>
  )
}

/**
 * The permission for Live, apart from every other. Turning it on is never one click: the page
 * first says what goes live and to whom, with the config main holds right then. It stands for
 * that config alone, so the question closes if the config changes under it.
 */
export function LiveConsent({
  config,
  consent,
  disabled,
  onChange,
}: {
  /** The config main holds. Null while the person has not chosen all of it. */
  config: LiveConfig | null
  consent: boolean
  disabled: boolean
  onChange: (consent: boolean) => void
}) {
  // The config the question was asked about, as text. Null when no question is open.
  const [asked, setAsked] = useState<string | null>(null)
  const [accepted, setAccepted] = useState(false)
  const now = config ? JSON.stringify(config) : null
  const asking = !disabled && asked !== null && asked === now && !consent
  const label = sky('Allow Live mode')
  const freeKey = config !== null && mayTrainOnKey(config)

  if (asked !== null && !asking) setAsked(null)
  if (accepted && !asking) setAccepted(false)
  const names = config && {
    provider: sky(LIVE_PROVIDER_COPY[config.provider].name),
    source: sky(LIVE_CREDENTIAL_COPY[config.credentialSource].via),
    media: sky(liveMediaWords(config)),
  }

  return (
    <SettingsRow
      label={label}
      description={sky(
        config
          ? 'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.'
          : 'Choose the provider, the credential and what goes live first.',
      )}
      muted={disabled}
      control={
        <Switch
          checked={consent}
          disabled={disabled || config === null}
          label={label}
          // Turning it off needs no question. Turning it on is never a single click.
          onChange={(next) => (next ? setAsked(now) : onChange(false))}
        />
      }
    >
      {asking && names && (
        <div
          role="group"
          aria-label={sky('Allow sending live to {provider}?', names)}
          data-live-consent-question
          className="space-y-2 rounded-lg border border-line-control bg-surface-sunken p-3"
        >
          <p className="text-[12.5px] font-semibold text-main">
            {sky('Allow sending live to {provider}?', names)}
          </p>
          <p className="text-[12px] text-secondary">
            {sky('Goes live: {media}. To: {provider}, {source}.', names)}
          </p>
          <p className="text-[12px] text-secondary">
            {sky('Protected apps and password fields pause everything.')}
          </p>
          {freeKey && (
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
              <label className="flex items-center gap-2 text-[12px] text-primary">
                <Checkbox checked={accepted} onCheckedChange={(checked) => setAccepted(checked)} />
                {sky('I understand. My key is paid, or I accept this.')}
              </label>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={freeKey && !accepted}
              onClick={() => {
                setAsked(null)
                onChange(true)
              }}
            >
              {sky('Allow')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsked(null)}>
              {sky('Not now')}
            </Button>
          </div>
        </div>
      )}
    </SettingsRow>
  )
}
