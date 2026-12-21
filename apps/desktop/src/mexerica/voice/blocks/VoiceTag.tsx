import clsx from 'clsx'

import { t } from '../../../i18n'
import { voiceModelProviderName } from '../providers'

import type { VoiceModelProvider } from '../../../../shared/mexerica/voice/model-catalog'
import type { ModelKey } from '../model-selection'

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

const hasWorkingKey = (provider: VoiceModelProvider, keys: ModelKey[] | undefined) =>
  Boolean(keys?.some((key) => key.provider === provider && key.status === 'ok'))

/** A provider's tag: paid with the person's key once it works, else the account still to connect. */
export function ProviderTag({
  provider,
  keys,
}: {
  provider: VoiceModelProvider
  keys: ModelKey[] | undefined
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
  note,
}: {
  standard?: { name: string; tag: string }
  providers: VoiceModelProvider[]
  keys: ModelKey[] | undefined
  /** A plain sentence under a provider, such as what it does with the audio. */
  note?: (provider: VoiceModelProvider) => string | null
}) {
  return (
    <details>
      <summary className="cursor-pointer rounded text-[12px] font-medium text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-line-focus">
        {t('Providers')}
      </summary>
      <ul className="mt-2 space-y-1">
        {standard && (
          <li className="flex items-center justify-between gap-3 text-[12px] text-secondary">
            <span>{standard.name}</span>
            <VoiceTag tone="good">{standard.tag}</VoiceTag>
          </li>
        )}
        {providers.map((provider) => (
          <li key={provider} className="space-y-0.5">
            <div className="flex items-center justify-between gap-3 text-[12px] text-secondary">
              <span>{voiceModelProviderName(provider)}</span>
              <ProviderTag provider={provider} keys={keys} />
            </div>
            {note?.(provider) && <p className="text-[11px] text-tertiary">{note(provider)}</p>}
          </li>
        ))}
      </ul>
    </details>
  )
}
