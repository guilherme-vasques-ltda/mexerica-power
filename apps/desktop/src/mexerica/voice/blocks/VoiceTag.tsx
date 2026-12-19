import clsx from 'clsx'

import { t } from '../../../i18n'
import { VOICE_PROVIDER_INFO } from '../providers'

import type { VoiceKey, VoiceProvider } from '../contract'

export type VoiceTagTone = 'good' | 'paid' | 'attention' | 'soon'

const TONES: Record<VoiceTagTone, string> = {
  good: 'text-success',
  paid: 'text-secondary',
  attention: 'text-warning',
  soon: 'text-tertiary',
}

/** A short word on what an option costs or needs, never a number. */
export function VoiceTag({ tone, children }: { tone: VoiceTagTone; children: string }) {
  return (
    <span
      className={clsx(
        'shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium',
        TONES[tone],
      )}
    >
      {children}
    </span>
  )
}

const hasWorkingKey = (provider: VoiceProvider, keys: VoiceKey[] | undefined) =>
  Boolean(keys?.some((key) => key.provider === provider && key.status === 'ok'))

/** A provider's tag: paid with the person's key once it works, else the account still to connect. */
export function ProviderTag({
  provider,
  keys,
}: {
  provider: VoiceProvider
  keys: VoiceKey[] | undefined
}) {
  return hasWorkingKey(provider, keys) ? (
    <VoiceTag tone="paid">{t('Paid to the provider, with your key')}</VoiceTag>
  ) : (
    <VoiceTag tone="attention">{t('Needs connecting')}</VoiceTag>
  )
}

/** What a block can use, one line each: the default that needs nothing, then each provider. */
export function VoiceOptionLines({
  standard,
  providers,
  keys,
}: {
  standard?: { name: string; tag: string }
  providers: VoiceProvider[]
  keys: VoiceKey[] | undefined
}) {
  return (
    <ul className="space-y-1">
      {standard && (
        <li className="flex items-center justify-between gap-3 text-[12px] text-secondary">
          <span>{standard.name}</span>
          <VoiceTag tone="good">{standard.tag}</VoiceTag>
        </li>
      )}
      {providers.map((provider) => (
        <li
          key={provider}
          className="flex items-center justify-between gap-3 text-[12px] text-secondary"
        >
          <span>{VOICE_PROVIDER_INFO[provider].name}</span>
          <ProviderTag provider={provider} keys={keys} />
        </li>
      ))}
    </ul>
  )
}
