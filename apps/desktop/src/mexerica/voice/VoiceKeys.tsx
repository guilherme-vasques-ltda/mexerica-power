import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import { voiceKeyPageLabel, voiceKeyTestFailed, voiceKeyTested } from './key-test'
import { VOICE_PROVIDER_INFO, voiceKeyStatusText } from './providers'
import { useVoiceKeyChange, useVoiceKeysQuery, VOICE_KEY_VAULT } from './use-voice'

import type { VoiceKey, VoiceProvider } from './contract'
import type { VoiceKeyTestResult } from './key-test'
import type { SavedKey } from './saved-keys'
import type { KeyVault } from './use-voice'

/** The engine's key: saved after the provider accepts it, then only its last four show. */
export function VoiceKeys({ userId, provider }: { userId: string; provider: VoiceProvider }) {
  const query = useVoiceKeysQuery(userId, true)
  const keys = query.data

  return (
    <div className="space-y-2 px-4 py-3">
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
      {keys !== undefined && (
        <VoiceKeyRow
          key={provider}
          bare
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
      )}
    </div>
  )
}

/** Keys saved while voice was on, shown where it is now off: they can only be removed. */
export function SavedVoiceKeys({
  userId,
  keys,
  offline = false,
  onRetry,
  hideKeySuffix = false,
}: {
  userId: string
  keys: VoiceKey[]
  offline?: boolean
  onRetry?: () => void
  hideKeySuffix?: boolean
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
              {voiceKeyStatusText(saved.status, saved.last4, hideKeySuffix)}
            </div>
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={Boolean(change.pending)}
            onClick={() => {
              if (!change.isBusy()) change.mutate({ kind: 'remove', provider: saved.provider })
            }}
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
  bare = false,
  hideKeySuffix = false,
  testFeedback,
  onSaved,
}: {
  userId: string
  provider: P
  vault: KeyVault<P>
  name: string
  link?: { href: string; label: string }
  saved: SavedKey<P> | undefined
  /** Inside a card that already names the provider: no frame and no name. */
  bare?: boolean
  hideKeySuffix?: boolean
  onSaved?: () => void
  testFeedback?: {
    result: VoiceKeyTestResult | null
    setResult: (result: VoiceKeyTestResult | null) => void
  }
}) {
  const field = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState('')
  // The button this row was pressed on: it keeps the keyboard focus while its change is saved.
  const [pressed, setPressed] = useState<'test' | 'remove' | null>(null)
  const [localTested, setLocalTested] = useState<VoiceKeyTestResult | null>(null)
  const tested = testFeedback ? testFeedback.result : localTested
  const setTested = testFeedback?.setResult ?? setLocalTested
  const change = useVoiceKeyChange(userId, vault)
  const value = draft.trim()
  const busy = Boolean(change.pending)
  const testing = change.pending?.kind === 'test' && change.pending.provider === provider

  const test = () => {
    if (change.isBusy()) return
    setPressed('test')
    setTested(null)
    void change.mutateAsync({ kind: 'test', provider }).then(
      (key) => setTested(voiceKeyTested(key)),
      (err: unknown) => setTested(voiceKeyTestFailed(parseAtlasError(err).code)),
    )
  }

  const save = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!value || change.isBusy()) return
    field.current?.focus()
    setDraft('')
    setTested(null)
    change.mutate(
      { kind: 'save', provider, sent: vault.save(provider, value) },
      {
        onSuccess: (savedKey) => {
          if (savedKey?.status === 'ok') onSaved?.()
        },
      },
    )
  }

  return (
    <form
      className={clsx('space-y-2', !bare && 'rounded-lg border border-main p-3')}
      onSubmit={save}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          {!bare && <div className="text-[13px] font-medium text-main">{name}</div>}
          <div
            className={clsx(
              'text-[12px]',
              saved?.status === 'invalid' ? 'text-warning' : 'text-tertiary',
            )}
          >
            {voiceKeyStatusText(saved?.status, saved?.last4, hideKeySuffix)}
          </div>
        </div>
        {saved && (
          <div className="flex gap-2">
            <Button
              size="xs"
              variant="secondary"
              type="button"
              disabled={busy}
              focusableWhenDisabled={pressed === 'test'}
              onClick={test}
            >
              {testing ? t('Testing…') : t('Test')}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              type="button"
              disabled={busy}
              focusableWhenDisabled={pressed === 'remove'}
              onClick={(event) => {
                if (change.isBusy()) return
                const button = event.currentTarget

                setPressed('remove')
                setTested(null)
                change.mutate(
                  { kind: 'remove', provider },
                  {
                    onSuccess: () => {
                      const at = document.activeElement

                      // The button may be gone already, which leaves the focus on the page.
                      if (at === button || at === document.body) field.current?.focus()
                    },
                  },
                )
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
          ref={field}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          aria-label={t('{vendor} API key', { vendor: name })}
          placeholder={saved ? t('Replace the key') : t('Paste a key')}
          onChange={(event) => setDraft(event.target.value)}
          className={clsx(inputClasses, 'font-mono')}
        />
        <Button size="sm" type="submit" disabled={!value || busy}>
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
