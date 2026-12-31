import { clsx } from 'clsx'
import { ArrowUp, RotateCcw } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, inputGroupControlClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { capyReason } from './personal-capy-failure'
import { call } from './personal-capy-queries'
import {
  attemptsId,
  capyConnectionState,
  editDraft,
  readDraft,
  resend,
  sendDraft,
  slowDown,
  subscribeCapyConnection,
} from './personal-capy-session'
import { CapyAttempts } from './PersonalCapyAttempts'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { History, Scope } from './personal-capy-queries'

type Receipt = { id: string; deduped: boolean }

export function CapyComposer({
  scope,
  target,
  name,
  data,
  refresh,
}: {
  scope: Scope
  target: CapyTarget
  name: string
  data: History | null
  refresh: () => void
}) {
  const id = attemptsId(scope, target)
  const draft = useSyncExternalStore(subscribeCapyConnection, () => readDraft(id))
  const uncertain = draft.clientKey && !draft.pending
  const [queued, setQueued] = useState<string>()

  useEffect(() => {
    if (!queued) return
    const timeout = setTimeout(() => setQueued(undefined), 5000)

    return () => clearTimeout(timeout)
  }, [queued])

  if (!data) return null
  const post = (text: string, clientKey: string) =>
    call<Receipt>(scope, { kind: 'capy-send', ...target, text, clientKey }).catch(
      (error: unknown) => {
        if (capyReason(error) === 'rate_limited') slowDown(id)
        throw error
      },
    )
  const current = () => capyConnectionState().version === scope.connectionVersion
  const after = (form: Element | null, receipt: string | undefined) => {
    if (!form?.isConnected) return
    setQueued(receipt)
    refresh()
  }
  const send = draft.pending ? t('Sending…') : uncertain ? t('Try again') : t('Send')

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!current()) return
        const form = event.currentTarget

        void sendDraft(id, post).then((receipt) => after(form, receipt))
      }}
    >
      <p className="text-[12px] text-secondary">
        {t('Anyone with access to this chat in Capy can read your message.')}
      </p>
      <InputGroup className="surface-raised composer-surface bg-composer relative rounded-[14px] px-2.5 pt-3 pb-2">
        <textarea
          rows={2}
          maxLength={4000}
          dir="auto"
          aria-label={t('Message {name}', { name })}
          placeholder={t('Message {name}', { name })}
          className={clsx(
            inputGroupControlClass,
            'block max-h-40 w-full resize-none px-1 text-[14px] text-main placeholder:text-tertiary',
          )}
          disabled={draft.pending}
          value={draft.text}
          onChange={(event) => editDraft(id, event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return
            event.preventDefault()
            if (!event.repeat) event.currentTarget.form?.requestSubmit()
          }}
        />
        <div className="mt-1 flex items-center justify-end">
          <IconButton
            type="submit"
            // A row dismissed above moves the box: the second click of a double click must not send.
            onClick={(event) => {
              if (event.detail > 1) event.preventDefault()
            }}
            label={send}
            icon={uncertain ? <RotateCcw aria-hidden /> : <ArrowUp aria-hidden strokeWidth={2.4} />}
            disabled={!draft.text.trim() || draft.pending}
            className="bg-action-primary text-inverse enabled:hover:bg-action-primary/90 enabled:hover:text-inverse disabled:bg-surface-sunken disabled:text-tertiary disabled:opacity-100"
          />
        </div>
      </InputGroup>
      {uncertain && (
        <p role="alert" className="text-[12px] text-secondary">
          {t('Could not confirm what happened to this message.')}
        </p>
      )}
      <CapyAttempts
        id={id}
        items={data.items}
        draftKey={draft.clientKey}
        queued={queued}
        retry={(clientKey, form) => {
          if (current()) void resend(id, clientKey, post).then((receipt) => after(form, receipt))
        }}
      />
    </form>
  )
}
