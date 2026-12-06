import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import { voiceKeyPageLabel, voiceKeyTestFailed, voiceKeyTested } from './key-test'
import { VOICE_PROVIDER_INFO, voiceKeyStatusText } from './providers'
import { useVoiceKeyChange, useVoiceKeysQuery, VOICE_KEY_VAULT } from './use-voice'

import type { VoiceKey, VoiceProvider } from './contract'
import type { SavedKey } from './saved-keys'
import type { VoiceKeyTestResult } from './key-test'
import type { KeyVault } from './use-voice'

/** One key per provider: saved after the provider accepts it, then only its last four show. */
export function VoiceKeys({ userId, providers }: { userId: string; providers: VoiceProvider[] }) {
  const query = useVoiceKeysQuery(userId, providers.length > 0)
  const keys = query.data

  if (providers.length === 0) return null

  return (
    <div className="mt-8 space-y-4">
      <SubHeader title={t('Your voice keys')} />
      <p className="text-[12px] text-tertiary">
        {t(
          'Live calls and provider voices use your own key, billed by the provider to you. The key is checked, then stored encrypted on the server; it is never shown again, and never reaches your Bots or the chat.',
        )}
      </p>
      {query.isError && (
        <div className="flex items-center gap-3">
          <p className="text-[12px] text-error">{t('Could not load your saved keys.')}</p>
          <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {keys === undefined && !query.isError && (
        <p className="text-[12px] text-tertiary">{t('Loading your saved keys…')}</p>
      )}
      {keys !== undefined &&
        providers.map((provider) => (
          <VoiceKeyRow
            key={provider}
            userId={userId}
            provider={provider}
            vault={VOICE_KEY_VAULT}
            name={VOICE_PROVIDER_INFO[provider].name}
            link={{
              href: VOICE_PROVIDER_INFO[provider].keysUrl,
              label: voiceKeyPageLabel(provider),
            }}
            saved={keys.find((key) => key.provider === provider)}
          />
        ))}
    </div>
  )
}

/** Keys saved while voice was on, shown where it is now off: they can only be removed. */
export function SavedVoiceKeys({
  userId,
  keys,
  offline = false,
  onRetry,
}: {
  userId: string
  keys: VoiceKey[]
  offline?: boolean
  onRetry?: () => void
}) {
  const change = useVoiceKeyChange(userId, VOICE_KEY_VAULT)

  if (keys.length === 0 && !offline) return null

  return (
    <div className="mt-8 space-y-4">
      <SubHeader title={t('Your voice keys')} />
      <p className="text-[12px] text-tertiary">
        {t('Voice is off for you right now. You can still remove the keys you saved.')}
      </p>
      {offline && (
        <div className="flex items-center gap-3">
          <p className="text-[12px] text-error">{t('Could not load your saved keys.')}</p>
          <Button size="xs" variant="secondary" onClick={onRetry}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {keys.map((saved) => (
        <div
          key={saved.provider}
          className="flex items-center justify-between gap-3 rounded-lg border border-main p-3"
        >
          <div>
            <div className="text-[13px] font-medium text-main">
              {VOICE_PROVIDER_INFO[saved.provider].name}
            </div>
            <div className="text-[12px] text-tertiary">
              {voiceKeyStatusText(saved.status, saved.last4)}
            </div>
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={change.isPending}
            onClick={() => change.mutate({ kind: 'remove', provider: saved.provider })}
          >
            {t('Remove')}
          </Button>
        </div>
      ))}
    </div>
  )
}

/** One saved key: paste, save, test and remove; only its last four characters ever show. */
export function VoiceKeyRow<P extends string>({
  userId,
  provider,
  vault,
  name,
  link,
  saved,
}: {
  userId: string
  provider: P
  vault: KeyVault<P>
  name: string
  link?: { href: string; label: string }
  saved: SavedKey<P> | undefined
}) {
  const [draft, setDraft] = useState('')
  const [tested, setTested] = useState<VoiceKeyTestResult | null>(null)
  const change = useVoiceKeyChange(userId, vault)
  const value = draft.trim()
  const testing = change.isPending && change.variables.kind === 'test'

  const test = () => {
    setTested(null)
    change.mutate(
      { kind: 'test', provider },
      {
        onSuccess: (key) => setTested(voiceKeyTested(key)),
        onError: (err) => setTested(voiceKeyTestFailed(parseAtlasError(err).code)),
      },
    )
  }

  const save = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!value || change.isPending) return
    setDraft('')
    setTested(null)
    change.mutate({
      kind: 'save',
      provider,
      sent: vault.save(provider, value),
    })
  }

  return (
    <form className="space-y-2 rounded-lg border border-main p-3" onSubmit={save}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[13px] font-medium text-main">{name}</div>
          <div
            className={clsx(
              'text-[12px]',
              saved?.status === 'invalid' ? 'text-warning' : 'text-tertiary',
            )}
          >
            {voiceKeyStatusText(saved?.status, saved?.last4)}
          </div>
        </div>
        {saved && (
          <div className="flex gap-2">
            <Button
              size="xs"
              variant="secondary"
              type="button"
              disabled={change.isPending}
              onClick={test}
            >
              {testing ? t('Testing…') : t('Test')}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              type="button"
              disabled={change.isPending}
              onClick={() => {
                setTested(null)
                change.mutate({ kind: 'remove', provider })
              }}
            >
              {t('Remove')}
            </Button>
          </div>
        )}
      </div>
      {saved && tested && (
        <p role="status" className={clsx('text-[12px]', tested.ok ? 'text-success' : 'text-error')}>
          {tested.text}
        </p>
      )}
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          aria-label={t('{vendor} API key', { vendor: name })}
          placeholder={saved ? t('Replace the key') : t('Paste a key')}
          onChange={(event) => setDraft(event.target.value)}
          className={clsx(inputClasses, 'font-mono')}
        />
        <Button size="sm" type="submit" disabled={!value || change.isPending}>
          {t('Save')}
        </Button>
      </div>
      {link && (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-fit items-center gap-1.5 text-xs text-secondary hover:text-main hover:underline"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {link.label}
        </a>
      )}
    </form>
  )
}
