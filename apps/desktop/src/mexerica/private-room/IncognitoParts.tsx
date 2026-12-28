// The pieces of the incognito side chat (MEP-1172): the first-time code check,
// the transcript and its own composer.
import clsx from 'clsx'
import { ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { inputGroupControlClass, InputGroup } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { compactCommand } from '../compact/compact'

import { hostUnavailableText } from './failure'
import { setIncognitoPanel } from './incognito-panel'

import type { PrivateHost, PrivateMessage } from './contract'

/** The one that answers in incognito: the only one that honors the no-tools turn. */
const ENGINE_NAME = 'Claude Code'

/** The one step a Bot on another computer needs the first time: the code that computer shows. */
export function ConfirmHost({
  host,
  again,
  onConfirm,
}: {
  host: PrivateHost
  /** The code changed after it was shown: this is the new one. */
  again?: boolean
  onConfirm: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-5 text-[13px]">
      {again && (
        <p className="text-main" role="status">
          {t('The code changed. Check the new code before you continue.')}
        </p>
      )}
      <p className="text-main">
        {t('This Bot runs on another computer: {name}.', { name: host.name || t('Bot computer') })}
      </p>
      <p className="text-secondary">
        {t('On that computer, open Settings › Vault and check that it shows this code:')}
      </p>
      <p className="font-mono text-[15px] text-main">{host.fingerprint}</p>
      <div className="flex gap-2">
        <Button variant="primary" size="sm" onClick={onConfirm}>
          {t('The code matches')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setIncognitoPanel({ bot: null })}>
          {t('Not now')}
        </Button>
      </div>
    </div>
  )
}

export function Transcript({
  messages,
  waiting,
  starting,
  interrupted,
}: {
  messages: PrivateMessage[]
  waiting: boolean
  starting: boolean
  interrupted: boolean
}) {
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, waiting])

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 selectable"
      aria-live="polite"
    >
      {messages.length === 0 && (
        <div className="flex flex-col gap-1 py-6 text-[13px]">
          <p className="font-medium text-main">
            {interrupted
              ? t('Incognito did not open')
              : starting
                ? t('Opening incognito…')
                : t('Only you and this Bot read this chat')}
          </p>
          {!starting && !interrupted && (
            <p className="text-secondary">
              {t(
                'It stays out of your history, and the server keeps it sealed. The Bot answers in text, without tools.',
              )}
            </p>
          )}
        </div>
      )}
      {messages.map((message, index) =>
        message.role === 'user' ? (
          <p
            key={index}
            className="user-message-bubble max-w-[85%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-tr-md px-3.5 py-2 text-[14px]"
          >
            {message.text}
          </p>
        ) : (
          <p
            key={index}
            className={clsx(
              'max-w-full whitespace-pre-wrap break-words text-[14px]',
              message.unavailable ? 'text-secondary' : 'text-main',
            )}
          >
            {message.unavailable ? hostUnavailableText() : message.text}
          </p>
        ),
      )}
      {waiting && (
        <p role="status" className="text-[13px] text-tertiary">
          {t('The Bot is writing…')}
        </p>
      )}
      <div ref={end} />
    </div>
  )
}

export function IncognitoComposer({
  disabled,
  onSend,
}: {
  disabled: boolean
  onSend: (text: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const empty = !draft.trim()

  useEffect(() => {
    if (!disabled) field.current?.focus()
  }, [disabled])

  const submit = async () => {
    const text = draft.trim()

    if (!text || sending || disabled) return
    // Each incognito message is an AI session of its own (private-room-host.ts).
    if (compactCommand(text)) {
      toast.info(t('In incognito every message starts fresh, so there is nothing to compact.'))
      if (compactCommand(text) === 'alone') setDraft('')

      return
    }
    setSending(true)
    setDraft('')
    if (!(await onSend(text))) setDraft(text)
    setSending(false)
  }

  return (
    <div className="flex-shrink-0 px-3 pb-3">
      <InputGroup className="relative surface-raised composer-surface bg-composer rounded-[14px] px-2.5 pb-2 pt-3">
        <textarea
          ref={field}
          value={draft}
          disabled={disabled}
          rows={2}
          aria-label={t('Message in incognito')}
          placeholder={t('Message in incognito')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void submit()
            }
          }}
          className={clsx(
            inputGroupControlClass,
            'block max-h-40 w-full resize-none px-1 text-[14px] text-main placeholder:text-tertiary',
          )}
        />
        <div className="mt-1 flex items-center gap-2">
          <Tooltip
            content={t('In incognito the Bot answers with {engine}, without tools.', {
              engine: ENGINE_NAME,
            })}
          >
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-secondary">
              <AgentProviderIcon provider="claude-code" className="size-3.5" aria-hidden />
              {ENGINE_NAME}
            </span>
          </Tooltip>
          <span className="flex-1" />
          <IconButton
            label={t('Send')}
            icon={<ArrowUp aria-hidden strokeWidth={2.4} />}
            disabled={disabled || empty || sending}
            onClick={() => void submit()}
            className="bg-action-primary text-inverse enabled:hover:bg-action-primary/90 enabled:hover:text-inverse disabled:bg-surface-sunken disabled:text-tertiary disabled:opacity-100"
          />
        </div>
      </InputGroup>
    </div>
  )
}
