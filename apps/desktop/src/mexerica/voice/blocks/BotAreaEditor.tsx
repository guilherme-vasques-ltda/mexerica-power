import clsx from 'clsx'
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../../api/errors'
import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { applyBotArea, changeBotArea, undoBotArea } from '../use-bot-voice-areas'

import type { AgentConversation } from '../../../api/agent-types'
import type { Area, Values, View } from '../bot-voice-areas'
import type { Receipt } from '../use-bot-voice-areas'
import type { ReactNode } from 'react'

const defaults: Values = {
  readAloud: { enabled: true, choice: null },
  live: { enabled: true, choice: null },
  tools: { transcription: false, translation: false },
}

const title = (area: Area, name?: string) => {
  switch (area) {
    case 'readAloud':
      return name ? t('Voice for {bot}', { bot: name }) : t('Voice for all Bots')
    case 'live':
      return name ? t('Call {bot}', { bot: name }) : t('Calls with all Bots')
    case 'tools':
      return name ? t('Audio and video for {bot}', { bot: name }) : t('Transcription for all Bots')
  }
}
const description = (area: Area) => {
  switch (area) {
    case 'readAloud':
      return (
        <>
          <strong className="font-semibold text-primary">{t('Text to speech (TTS).')}</strong>{' '}
          {t(
            'The Bot reads a reply it has already written. This is the least expensive way to hear messages. Use the speaker below a reply to hear the Bot.',
          )}
        </>
      )
    case 'live':
      return (
        <>
          <strong className="font-semibold text-primary">{t('Speech to speech.')}</strong>{' '}
          {t(
            'Speak and the Bot replies right away, like a phone call. It feels more natural but usually costs more than reading replies. Use the phone beside the microphone to call the Bot.',
          )}
        </>
      )
    case 'tools':
      return t('Send a recording in the conversation and ask the Bot to turn it into text.')
  }
}
const botName = (bot: AgentConversation) => bot.title || t('Bot|deviceApps')

function BatchStatus({ total, failed, undo }: { total: number; failed: number; undo: boolean }) {
  const count = total - failed

  return (
    <p role="status" className={clsx('text-[12px]', failed ? 'text-warning' : 'text-success')}>
      {undo
        ? t('Restored: {count} of {total} Bots.', { count, total })
        : t('Updated: {count} of {total} Bots.', { count, total })}
      {failed > 0 && ` ${t('Check the Bots that were not updated before trying again.')}`}
    </p>
  )
}

type EditorProps<A extends Area> = {
  userId: string
  teamId: string
  area: A
  slots: { botId: string; ifRevision: string }[]
  bot?: AgentConversation
  view?: View<A>
  initialView?: View<A>
  fallback: boolean
  listed: number
  active: boolean
  normalize: (value: Values[A]) => Values[A]
  enabled: (value: Values[A]) => boolean
  setEnabled: (value: Values[A], enabled: boolean) => Values[A]
  fields: (value: Values[A], update: (value: Values[A]) => void, busy: boolean) => ReactNode
}

function AreaEditor<A extends Area>({
  userId,
  teamId,
  area,
  slots,
  bot,
  view,
  initialView,
  fallback,
  listed,
  active,
  normalize,
  enabled,
  setEnabled,
  fields,
}: EditorProps<A>) {
  const initial = view?.value ?? initialView?.value ?? defaults[area]
  const [draft, setDraft] = useState<{ revision: string | undefined; value: Values[A] }>()
  const [working, setWorking] = useState(false)
  const [receipts, setReceipts] = useState<Receipt<A>[]>([])
  const [applied, setApplied] = useState<{ total: number; failed: number; undo: boolean }>()
  const [error, setError] = useState('')
  const lock = useRef(false)
  const edited = draft && draft.revision === view?.revision ? draft.value : undefined
  const value = edited ?? initial
  const edit = (value: Values[A]) => {
    setDraft({ revision: view?.revision, value })
    setApplied(undefined)
    setError('')
  }
  const run = async (operation: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setWorking(true)
    setError('')
    setApplied(undefined)
    try {
      await operation()
    } catch (error) {
      const code = parseAtlasError(error).code

      setError(
        code === 'bot_voice_conflict'
          ? t('These settings changed. Review the current settings before saving again.')
          : code === 'voice_key_missing'
            ? t('Connect the service in Add connection before saving.')
            : t('Could not save the voice'),
      )
    } finally {
      lock.current = false
      setWorking(false)
    }
  }
  const apply = (write: Values[A] | null) =>
    run(async () => {
      if (bot && view) {
        const saved = await changeBotArea(userId, teamId, area, bot.sessionId, {
          value: write,
          ifRevision: view.revision,
        })

        setReceipts([saved])
        setDraft(undefined)
        setApplied({ total: 1, failed: 0, undo: false })

        return
      }
      const results = await applyBotArea(userId, teamId, area, write, slots)
      const saved = results.filter((entry) => entry.ok)

      setReceipts(saved)
      setApplied({ total: listed, failed: listed - saved.length, undo: false })
    })
  const undo = () =>
    run(async () => {
      const outcomes = await undoBotArea(userId, teamId, area, receipts)
      const retry = outcomes.flatMap((outcome, index) =>
        outcome.status === 'rejected' &&
        parseAtlasError(outcome.reason).code !== 'bot_voice_conflict'
          ? [receipts[index]]
          : [],
      )

      setReceipts(retry)
      setApplied({
        total: outcomes.length,
        failed: outcomes.filter((outcome) => outcome.status === 'rejected').length,
        undo: true,
      })
    })
  const canWrite = bot ? Boolean(view) : slots.length > 0
  const appliedToAll = !bot && applied && !applied.undo && applied.failed === 0

  return (
    <section className="min-w-0 space-y-4">
      <header className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[19px] font-semibold leading-tight tracking-tight text-primary">
            {title(area, bot && botName(bot))}
          </h2>
          <p className="mt-1.5 text-[13px] leading-[1.45] text-secondary">{description(area)}</p>
          {view?.inherited && (
            <p className="mt-1 text-[12px] text-secondary">{t('Using inherited settings')}</p>
          )}
        </div>
        {active && canWrite && (
          <LabeledVoiceSwitch
            label={title(area, bot && botName(bot))}
            checked={enabled(value)}
            disabled={working}
            onChange={(next) => edit(setEnabled(value, next))}
          />
        )}
      </header>
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-y border-line-control py-3">
        {!bot && (
          <p className="me-auto max-w-[30em] text-[13px] leading-[1.45] text-secondary">
            {t(
              'Apply these settings to the {count} Bots shown here, only in “{area}”. Other areas do not change.',
              {
                count: listed,
                area:
                  area === 'readAloud'
                    ? t('Reading and dictation')
                    : area === 'live'
                      ? t('Live voice')
                      : t('Transcription and translation'),
              },
            )}
          </p>
        )}
        {receipts.length > 0 && (
          <Button size="sm" variant="secondary" disabled={working} onClick={() => void undo()}>
            {t('Undo')}
          </Button>
        )}
        <Button
          className="shrink-0"
          disabled={working || !canWrite || (bot ? !edited : Boolean(appliedToAll))}
          onClick={() => void apply(normalize(value))}
        >
          {bot ? t('Save') : appliedToAll ? t('Applied to all') : t('Apply to all')}
        </Button>
      </div>
      {fallback && (
        <p role="status" className="text-[12px] text-warning">
          {t('Some Bots’ settings could not be loaded.')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-error">
          {error}
        </p>
      )}
      {applied && <BatchStatus {...applied} />}
      {active && canWrite && fields(value, edit, working)}
      {!view?.inherited && (
        <Button
          size="sm"
          variant="ghost"
          disabled={working || !canWrite}
          onClick={() => void apply(null)}
        >
          {bot ? t('Restore inherited settings') : t('Restore inherited settings for all')}
        </Button>
      )}
    </section>
  )
}

export function AreaEditors<A extends Area>({ bot, view, active, ...props }: EditorProps<A>) {
  return (
    <>
      <div hidden={Boolean(bot)} inert={Boolean(bot)}>
        <AreaEditor {...props} active={active && !bot} />
      </div>
      {bot && <AreaEditor {...props} key={bot.sessionId} bot={bot} view={view} active={active} />}
    </>
  )
}

export function LabeledVoiceSwitch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <Switch label={label} checked={checked} onChange={onChange} disabled={disabled} />
      <span aria-hidden className="text-[13px] font-semibold text-primary">
        {checked ? t('On') : t('Off|audioTools')}
      </span>
    </div>
  )
}
