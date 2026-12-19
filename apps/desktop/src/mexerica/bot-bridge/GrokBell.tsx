import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { grokRoutineInstruction, grokSetupMessage } from './grokSetup'
import { CopyButton, Step } from './steps'
import { bridgeCall } from './useExternalBots'

import type { BellView } from '../../../shared/mexerica/bot-bridge'

type Shared = {
  teamId: string
  id: string
  refresh: () => Promise<unknown>
}

/** Steps 4 and 5 of the Grok page: the routine Mexerica rings, then its switch and a test. */
export function GrokBell({ bell, ...shared }: Shared & { bell: BellView }) {
  const [editing, setEditing] = useState(false)

  return (
    <div className="space-y-3">
      <h2 className="text-[16px] font-semibold text-main">{t('Wake Grok when you write')}</h2>
      <p className="text-[13px] text-secondary">
        {t(
          'Mexerica rings a routine in Grok when a message waits, without its content. Grok then fetches it and answers here.',
        )}
      </p>
      <ol className="space-y-4 text-[13px] text-main">
        <Step n={4}>
          <p>
            {t(
              'Paste this message in your chat with Grok. It asks Grok to create the routine Mexerica rings.',
            )}
          </p>
          <CopyButton value={grokSetupMessage()} label={t('Copy message for Grok')} />
        </Step>
        <Step n={5}>
          {bell.configured && !editing ? (
            <BellOn bell={bell} onChange={() => setEditing(true)} {...shared} />
          ) : (
            <BellForm
              onDone={() => setEditing(false)}
              onCancel={bell.configured ? () => setEditing(false) : undefined}
              {...shared}
            />
          )}
        </Step>
      </ol>
      <details className="text-[13px] text-secondary">
        <summary className="cursor-pointer text-main">
          {t('Grok said no, or is not answering?')}
        </summary>
        <ul className="mt-2 list-disc space-y-2 pl-5">
          <li>{t('Start a new chat in Grok and paste the message again.')}</li>
          <li className="space-y-2">
            <p>{t('If the routine already exists, give it just this instruction:')}</p>
            <CopyButton value={grokRoutineInstruction()} label={t('Copy instruction')} />
          </li>
          <li>{t('In Grok, check that the routine is not paused and still has the same key.')}</li>
          <li>
            {t(
              'Without the routine, Grok answers only when you ask there: “check my messages on Mexerica”.',
            )}
          </li>
        </ul>
      </details>
    </div>
  )
}

function BellOn({
  bell,
  teamId,
  id,
  refresh,
  onChange,
}: Shared & { bell: Extract<BellView, { configured: true }>; onChange: () => void }) {
  const [busy, setBusy] = useState(false)
  const run = async (op: 'on' | 'off' | 'test') => {
    setBusy(true)
    try {
      await bridgeCall(
        teamId,
        op === 'test' ? { kind: 'bell-test', id } : { kind: 'bell-switch', id, on: op === 'on' },
      )
      await refresh()
      if (op === 'test') toast.success(t('Grok was notified. The answer comes back to this chat.'))
    } catch (error) {
      toast.apiError(t('Could not update the Bot'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p>{t('Routine connected on {host}.', { host: bell.host })}</p>
      {bell.failed && (
        <p className="text-[12px] text-status-warning" role="status">
          {bell.failed === 'rejected'
            ? t('Grok refused the last notice. Check the routine’s key, or that it is not paused.')
            : t('Could not reach Grok on the last notice. Mexerica tries again.')}
        </p>
      )}
      <label className="flex items-center justify-between gap-3 rounded-lg bg-surface-sunken px-3 py-2">
        <span>{t('Notify Grok when I write')}</span>
        <Switch
          checked={bell.on}
          disabled={busy}
          label={t('Notify Grok when I write')}
          onChange={(next) => void run(next ? 'on' : 'off')}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy || !bell.on}
          onClick={() => void run('test')}
        >
          {t('Test now')}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onChange}>
          {t('Change routine')}
        </Button>
      </div>
    </>
  )
}

function BellForm({
  teamId,
  id,
  refresh,
  onDone,
  onCancel,
}: Shared & { onDone: () => void; onCancel?: () => void }) {
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const save = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      await bridgeCall(teamId, { kind: 'bell', id, url: url.trim(), key: key.trim() })
      setKey('')
      await refresh()
      onDone()
    } catch (error) {
      toast.apiError(t('Check the routine’s address and key, then try again.'), error)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <p>{t('Paste here what Grok shows in the routine’s Webhook section:')}</p>
      <input
        className={inputClasses}
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        aria-label={t('Routine address (URL)')}
        placeholder={t('Routine address (URL)')}
        maxLength={2048}
        value={url}
        onChange={(event) => setUrl(event.target.value)}
      />
      <input
        className={inputClasses}
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label={t('Routine key')}
        placeholder={t('Routine key')}
        maxLength={600}
        value={key}
        onChange={(event) => setKey(event.target.value)}
      />
      <p className="text-[12px] text-tertiary">
        {t(
          'The key is stored encrypted, is used only to notify Grok, and is deleted when you disconnect.',
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || !url.trim() || !key.trim()}>
          {t('Save routine')}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}
