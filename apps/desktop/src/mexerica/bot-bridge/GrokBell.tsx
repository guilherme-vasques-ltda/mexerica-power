// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { ago, isDate } from './connectionState'
import { grokRoutineInstruction, grokSetupMessage } from './grokSetup'
import { useNow } from './stateText'
import { CopyButton, Step } from './steps'
import { bridgeCall } from './useExternalBots'

import type { BellView } from '../../../shared/mexerica/bot-bridge'

type Shared = { teamId: string; id: string; refresh: () => Promise<unknown> }
type Saved = Extract<BellView, { configured: true }>

/** Setup and controls for the notice routine. */
export function GrokBell({
  bell,
  ready,
  missed,
  ...shared
}: Shared & { bell: BellView; ready: boolean; missed: boolean }) {
  const [editing, setEditing] = useState(false)
  const saved = bell.configured && !editing ? bell : undefined
  const form = (
    <BellForm
      onDone={() => setEditing(false)}
      onCancel={bell.configured ? () => setEditing(false) : undefined}
      {...shared}
    />
  )
  const controls = saved && (
    <BellOn bell={saved} missed={missed} onChange={() => setEditing(true)} {...shared} />
  )

  return (
    <div className="space-y-3">
      <h2 className="text-[16px] font-semibold text-main">{t('Notify Grok automatically')}</h2>
      <p className="text-[13px] text-secondary">
        {t('Mexerica can notify Grok that a message is waiting without sharing the text.')}
      </p>
      {ready ? (
        <div className="space-y-3 text-[13px] text-main">{controls ?? form}</div>
      ) : (
        <ol start={4} className="space-y-4 text-[13px] text-main">
          <Step n={4}>
            <p>
              {t(
                'Paste this message in your chat with Grok. It asks Grok to create the routine that receives Mexerica’s notice.',
              )}
            </p>
            <SetupMessage />
          </Step>
          <Step n={5}>{controls ?? form}</Step>
        </ol>
      )}
      <details
        className="text-[13px] text-secondary"
        open={
          missed ||
          Boolean(saved?.failed) ||
          saved?.test?.status === 'rejected' ||
          saved?.test?.status === 'unreachable'
        }
      >
        <summary className="cursor-pointer text-main">
          {t('Grok said no, or is not answering?')}
        </summary>
        <ul className="mt-2 list-disc space-y-2 pl-5">
          <li className="space-y-2">
            <p>{t('Start a new chat in Grok and paste the message again.')}</p>
            {ready && <SetupMessage />}
          </li>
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

/** The message to paste in Grok, with a way to read it first: it speaks for the person. */
function SetupMessage() {
  const message = grokSetupMessage()

  return (
    <div className="space-y-2">
      <CopyButton value={message} label={t('Copy message for Grok')} />
      <details className="text-[13px] text-secondary">
        <summary className="cursor-pointer">{t('See the message')}</summary>
        <p className="mt-2 whitespace-pre-line rounded-md border border-line-control px-3 py-2">
          {message}
        </p>
      </details>
    </div>
  )
}

function BellOn({
  bell,
  missed,
  teamId,
  id,
  refresh,
  onChange,
}: Shared & { bell: Saved; missed: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState<'switch' | 'test'>()
  const running = useRef(false)
  const run = async (op: 'on' | 'off' | 'test') => {
    if (running.current) return
    running.current = true
    setBusy(op === 'test' ? 'test' : 'switch')
    try {
      await bridgeCall(
        teamId,
        op === 'test' ? { kind: 'bell-test', id } : { kind: 'bell-switch', id, on: op === 'on' },
      )
      if (op === 'test') toast.success(t('Test scheduled'))
      await refresh()
    } catch (error) {
      toast.apiError(
        op === 'test' ? t('Could not schedule the test') : t('Could not update the Bot'),
        error,
      )
    } finally {
      running.current = false
      setBusy(undefined)
    }
  }

  return (
    <>
      <p>{t('Grok routine saved.')}</p>
      {bell.test && <BellTestStatus test={bell.test} />}
      {missed && (
        <p className="text-[12px] text-status-warning" role="status">
          {t('Grok did not come to fetch the last message. See below what to check.')}
        </p>
      )}
      {bell.failed && (
        <p className="text-[12px] text-status-warning" role="status">
          {bell.failed === 'rejected'
            ? t('Grok refused the last notice. Check the routine’s key, or that it is not paused.')
            : t('Could not reach Grok on the last notice. Mexerica tries again.')}
        </p>
      )}
      <label className="flex items-center justify-between gap-3 rounded-lg border border-line-control px-3 py-2">
        <span>{t('Notify Grok when I write')}</span>
        <Switch
          checked={bell.on}
          disabled={busy !== undefined}
          label={t('Notify Grok when I write')}
          onChange={(next) => void run(next ? 'on' : 'off')}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy !== undefined || !bell.on}
          onClick={() => void run('test')}
        >
          {busy === 'test' ? t('Scheduling…') : t('Test now')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy !== undefined}
          onClick={onChange}
        >
          {t('Change routine')}
        </Button>
        {!bell.on && (
          <span className="text-[12px] text-tertiary">{t('Turn on the notice to test.')}</span>
        )}
      </div>
    </>
  )
}

function BellTestStatus({ test }: { test: NonNullable<Saved['test']> }) {
  const now = useNow()
  const time = isDate(test.completedAt) ? ago(test.completedAt, now, locale) : undefined
  const failed = test.status === 'rejected' || test.status === 'unreachable'
  const messages = {
    scheduled: () => t('Test scheduled'),
    accepted: () => (time ? t('Notice accepted {time}', { time }) : t('Notice accepted')),
    rejected: () =>
      t('Grok refused the last notice. Check the routine’s key, or that it is not paused.'),
    unreachable: () => t('Could not notify Grok. Try again.'),
  }
  const text = messages[test.status]?.()

  return text ? (
    <p role="status" className={failed ? 'text-status-warning' : 'text-secondary'}>
      {text}
    </p>
  ) : null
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
      toast.apiError(t('Could not save the routine.'), error, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const field = 'block space-y-1'
  const caption = 'text-[12px] font-medium text-secondary'

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <p>{t('Paste the address and key Grok shows in the routine, under “Webhook”:')}</p>
      <label className={field}>
        <span className={caption}>{t('Routine address')}</span>
        <input
          className={inputClasses}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('Starts with https://')}
          maxLength={2048}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      <label className={field}>
        <span className={caption}>{t('Routine key')}</span>
        <input
          className={inputClasses}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('Paste the key here')}
          maxLength={600}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
      </label>
      <p className="text-[12px] text-tertiary">
        {t(
          'The key is stored encrypted, is used only to notify Grok, and is deleted when you disconnect.',
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || !url.trim() || !key.trim()}>
          {busy ? t('Saving…') : t('Save routine')}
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
