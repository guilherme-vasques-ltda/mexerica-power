import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import { VOICE_PROVIDER_INFO, voiceKeyStatusText } from './providers'
import { useVoiceKeyChange, useVoiceKeysQuery } from './use-voice'

import type { VoiceKey, VoiceProvider } from './contract'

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
            saved={keys.find((key) => key.provider === provider)}
          />
        ))}
    </div>
  )
}

function VoiceKeyRow({
  userId,
  provider,
  saved,
}: {
  userId: string
  provider: VoiceProvider
  saved: VoiceKey | undefined
}) {
  const [draft, setDraft] = useState('')
  const change = useVoiceKeyChange(userId)
  const { name, keysUrl } = VOICE_PROVIDER_INFO[provider]
  const value = draft.trim()

  const save = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!value || change.isPending) return
    setDraft('')
    let held = value

    change.mutate({
      kind: 'save',
      provider,
      take: () => {
        const key = held

        held = ''

        return key
      },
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
              onClick={() => change.mutate({ kind: 'test', provider })}
            >
              {t('Test')}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              type="button"
              disabled={change.isPending}
              onClick={() => change.mutate({ kind: 'remove', provider })}
            >
              {t('Remove')}
            </Button>
          </div>
        )}
      </div>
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
      <a
        href={keysUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1.5 text-xs text-secondary hover:text-main hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {t('Get a {vendor} key', { vendor: name })}
      </a>
    </form>
  )
}
