// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { AGENT_KEY_PAGES, serviceName } from './agentChat'

import type { AgentProviderId, AgentRemote } from '../../../shared/mexerica/bot-bridge'

export function KeyForm({
  provider,
  refused,
  busy,
  onSubmit,
  autoFocus = true,
}: {
  provider: AgentProviderId
  /** Off where the form can appear on its own, so it never takes the focus. */
  autoFocus?: boolean
  refused?: boolean
  busy: boolean
  onSubmit: (key: string, org: string) => void
}) {
  const [key, setKey] = useState('')
  const [org, setOrg] = useState('')
  // Two key forms can be open at once, the page's and Manage's.
  const id = useId()
  const devin = provider === 'devin'
  const ready = key.trim().length >= 16 && (!devin || /^org-[\w-]{2,80}$/u.test(org.trim()))

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready && !busy) onSubmit(key.trim(), org.trim())
      }}
    >
      <p className="text-secondary">
        {devin
          ? t(
              'Chat with Devin here. Mexerica uses your Devin key to send your messages and bring back the answers.',
            )
          : t(
              'Chat with your Capy Captains here. Mexerica uses your Capy key to send your messages and bring back the answers.',
            )}
      </p>
      {refused && (
        <p role="alert" className="text-status-danger">
          {devin
            ? t('Devin did not accept the key or the organization. Check both.')
            : t('{service} did not accept the key. Paste a new key.', {
                service: serviceName(provider),
              })}
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-key`} className="block font-medium text-main">
          {t('{service} key', { service: serviceName(provider) })}
        </label>
        <input
          id={`${id}-key`}
          aria-describedby={`${id}-help`}
          autoFocus={autoFocus}
          type="password"
          autoComplete="off"
          spellCheck={false}
          className={inputClasses}
          placeholder={devin ? undefined : 'capy_…'}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        <p id={`${id}-help`} className="text-[12px] text-tertiary">
          {devin
            ? t('In Devin, open Settings › API keys and create a key.')
            : t('In Capy, open Settings › API and create a key. It shows only once.')}
        </p>
      </div>
      {devin && (
        <div className="space-y-1.5">
          <label htmlFor="agent-org" className="block font-medium text-main">
            {t('Devin organization')}
          </label>
          <input
            id="agent-org"
            aria-describedby="agent-org-help"
            className={inputClasses}
            autoComplete="off"
            spellCheck={false}
            placeholder="org-…"
            value={org}
            onChange={(event) => setOrg(event.target.value)}
          />
          <p id="agent-org-help" className="text-[12px] text-tertiary">
            {t('It starts with org- and is on the same Devin page as the key.')}
          </p>
        </div>
      )}
      <p className="text-[12px] text-tertiary">
        {t(
          'The key is stored encrypted on the Mexerica server, never comes back to the app or to the Bots, and is deleted when you disconnect.',
        )}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a
          href={AGENT_KEY_PAGES[provider]}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-action-primary hover:underline"
        >
          {t('How to get the key')}
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
        <Button type="submit" disabled={!ready || busy}>
          {busy ? t('Testing…') : t('Test and save')}
        </Button>
      </div>
    </form>
  )
}

export function Picker({
  provider,
  remotes,
  chats,
  busy,
  onOpen,
  onShow,
  onDisconnect,
}: {
  provider: AgentProviderId
  remotes: AgentRemote[]
  /** Captains that already have a chat here, and that chat. */
  chats: ReadonlyMap<string, string>
  busy: boolean
  onOpen: (remote: AgentRemote) => void
  onShow: (channel: string) => void
  onDisconnect: () => void
}) {
  const [selected, setSelected] = useState(remotes[0]?.id ?? '')
  const remote = remotes.find((item) => item.id === selected)
  const existing = remote ? chats.get(remote.id) : undefined

  return (
    <div className="space-y-4">
      {remotes.length === 0 ? (
        <p className="text-secondary">
          {t('No Captains in this Capy account yet. Create one in Capy, then come back.')}
        </p>
      ) : (
        <>
          <p id="agent-remote-label" className="text-secondary">
            {provider === 'capy'
              ? t('Choose the Captain. Each one gets its own chat, inside Capy on the list.')
              : t('Each chat with Devin is a new Devin session.')}
          </p>
          <RadioGroup
            value={selected}
            onValueChange={(next: string) => setSelected(next)}
            aria-labelledby="agent-remote-label"
            className="max-h-[320px] space-y-2 overflow-y-auto scrollbar-thin"
          >
            {remotes.map((option) => (
              <Radio.Root
                key={option.id}
                value={option.id}
                className={clsx(
                  'flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3 py-2.5 text-left outline-none transition-colors',
                  'focus-visible:ring-2 focus-visible:ring-line-focus',
                  option.id === selected
                    ? 'border-action-primary bg-state-selected'
                    : 'border-line-control hover:bg-state-hover',
                )}
              >
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-primary">
                  {option.name}
                  {chats.has(option.id) && (
                    <span className="rounded-full border border-line-control px-1.5 text-[11px] font-normal text-tertiary">
                      {t('Chat open')}
                    </span>
                  )}
                </span>
                {option.description && (
                  <span className="text-[12px] leading-snug text-secondary">
                    {option.description}
                  </span>
                )}
              </Radio.Root>
            ))}
          </RadioGroup>
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDisconnect}>
          {t('Disconnect {service}', { service: serviceName(provider) })}
        </Button>
        {remote && existing && (
          <Button type="button" disabled={busy} onClick={() => onShow(existing)}>
            {t('Open chat')}
          </Button>
        )}
        {remote && !existing && (
          <Button type="button" disabled={busy} onClick={() => onOpen(remote)}>
            {busy ? t('Opening…') : t('Start chat')}
          </Button>
        )}
      </div>
    </div>
  )
}
