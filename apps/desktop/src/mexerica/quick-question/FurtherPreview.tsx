import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { driveCopyKeyEnabled, driveHosts } from '../drive/client'
import { openDriveDocument } from '../drive/open'

import { driveMarkdown, initialChecks, plainCarry } from './carry.ts'
import { DestinationFields } from './DestinationFields.tsx'
import { FurtherActions } from './FurtherActions.tsx'
import { useFurtherBots } from './furtherBots.ts'
import {
  furtherTitle,
  leaveForAgent,
  leaveForDrive,
  openPersonalDrive,
  readFurther,
} from './furtherLeave.ts'
import { SourceChoices } from './SourceChoices.tsx'

import type {
  QuickQuestionAnswer,
  QuickQuestionSource,
} from '../../../shared/mexerica/quick-question.ts'
import type { ContinuedRead } from './SourceChoices.tsx'

type Destination = '' | 'agent' | 'drive'

/** The preview: an editable excerpt, chosen sources, and an explicit destination. */
export function FurtherPreview({
  teamId,
  userId,
  question,
  answer,
  initialExcerpt,
  onBack,
}: {
  teamId: string
  userId: string
  question: string
  answer: QuickQuestionAnswer
  initialExcerpt: string
  onBack: () => void
}) {
  const excerptId = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const [excerpt, setExcerpt] = useState(initialExcerpt)
  const [checked, setChecked] = useState(
    () => new Set(initialChecks(initialExcerpt, answer.sources)),
  )
  const [destination, setDestination] = useState<Destination>('')
  const [botId, setBotId] = useState('')
  const [reads, setReads] = useState<Record<number, ContinuedRead>>({})
  const [notice, setNotice] = useState('')
  const [saved, setSaved] = useState<{ key: string; id: string }>()
  const [uncertain, setUncertain] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [chooseHost, setChooseHost] = useState(false)
  const [host, setHost] = useState('')
  const [busy, setBusy] = useState(false)
  const [readingId, setReadingId] = useState<number>()
  const [drafted, setDrafted] = useState('')
  const [copyKey, setCopyKey] = useState(() => crypto.randomUUID())
  const onceFor = useRef('')
  const once = useRef('')
  const saving = useRef(false)
  const bots = useFurtherBots(teamId, userId)
  const copyKeys = useQuery(
    {
      queryKey: ['user', userId, 'mexerica-drive-copy-key'],
      queryFn: driveCopyKeyEnabled,
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )
  const hosts = useQuery(
    {
      queryKey: ['team', teamId, 'drive', 'hosts', 'quick-question'],
      queryFn: () => driveHosts(teamId),
      enabled: chooseHost,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )
  const sources = answer.sources.filter((source) => checked.has(source.id))
  const text = plainCarry(question, excerpt, sources)
  const draftKey = `${botId}\n${text}`
  const canLeave = excerpt.trim().length > 0 && !busy
  const bot = bots.data?.find((row) => row.sessionId === botId)

  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])

  function rotate() {
    setCopyKey(crypto.randomUUID())
    setSaved(undefined)
    setUncertain(false)
    setConflict(false)
  }

  function toggle(id: number, on: boolean) {
    rotate()
    setChecked((current) => {
      const next = new Set(current)

      if (on) next.add(id)
      else next.delete(id)

      return next
    })
  }

  async function readRest(source: QuickQuestionSource, token: string) {
    if (readingId !== undefined) return
    setReadingId(source.id)
    setNotice('')
    const more = await readFurther(() =>
      window.api.mexericaContinueQuickQuestion({
        teamId,
        id: answer.id,
        url: source.url,
        continuation: token,
      }),
    )

    if (more) setReads((current) => ({ ...current, [source.id]: more }))
    setReadingId(undefined)
  }

  async function toAgent() {
    if (!bot || saving.current || drafted === draftKey) return
    saving.current = true
    setBusy(true)
    setNotice('')
    if (onceFor.current !== draftKey) {
      onceFor.current = draftKey
      once.current = crypto.randomUUID()
    }
    const result = await leaveForAgent({
      teamId,
      userId,
      botId: bot.sessionId,
      text,
      once: once.current,
    })

    saving.current = false
    setBusy(false)
    if (result === 'added') setDrafted(draftKey)
    else if (result === 'lost')
      setNotice(t('That chat is no longer yours. Choose another destination.'))
  }

  async function toDrive(another = false) {
    if (saving.current) return
    if (uncertain && !another) return openPersonalDrive(teamId)
    if (saved && saved.key === copyKey && !another) return openDriveDocument(teamId, saved.id)
    const key = another ? crypto.randomUUID() : copyKey

    if (another) setCopyKey(key)
    saving.current = true
    setBusy(true)
    setNotice('')
    const outcome = await leaveForDrive(teamId, {
      scope: 'personal',
      title: furtherTitle(question),
      content: driveMarkdown(question, excerpt, sources),
      folder: '',
      template: false,
      ...(copyKeys.data ? { copyKey: key } : {}),
      ...(chooseHost && host ? { host } : {}),
    })

    saving.current = false
    setBusy(false)
    if (outcome.kind === 'saved') {
      setSaved({ key, id: outcome.id })
      setConflict(false)
      setUncertain(false)
      openDriveDocument(teamId, outcome.id)
    } else if (outcome.kind === 'uncertain') setUncertain(true)
    else if (outcome.kind === 'conflict') setConflict(true)
    else if (outcome.kind === 'host') {
      setChooseHost(true)
      setHost('')
    }
  }

  const sameCopy = saved?.key === copyKey
  const ready =
    canLeave &&
    (destination === 'agent'
      ? Boolean(bot) && drafted !== draftKey
      : destination === 'drive' && copyKeys.isSuccess && (!chooseHost || Boolean(host)))

  return (
    <div className="flex flex-col gap-3" data-quick-further>
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          {t('Back')}
        </Button>
      </div>
      <p dir="auto" className="whitespace-pre-wrap break-words font-medium text-main">
        {question}
      </p>
      <label htmlFor={excerptId} className="text-main">
        {t('Excerpt')}
      </label>
      <textarea
        id={excerptId}
        ref={field}
        dir="auto"
        rows={4}
        value={excerpt}
        onChange={(event) => {
          rotate()
          setExcerpt(event.target.value)
        }}
        className={`${fieldClass} min-w-0 resize-y p-2`}
      />
      <SourceChoices
        sources={answer.sources}
        checked={checked}
        reads={reads}
        readingId={readingId}
        onToggle={toggle}
        onRead={(source, token) => void readRest(source, token)}
        onAdd={(added) =>
          setExcerpt((current) => {
            if (current.endsWith(added)) return current
            rotate()

            return `${current.trimEnd()}\n\n${added}`
          })
        }
      />
      <DestinationFields
        destination={destination}
        bots={bots.data ?? []}
        botsPending={bots.isPending}
        botsFailed={bots.isError}
        botId={botId}
        chooseHost={chooseHost}
        hosts={hosts.data ?? []}
        hostsPending={hosts.isPending}
        host={host}
        onDestination={(next) => {
          if (next !== destination) rotate()
          setDestination(next)
        }}
        onBot={setBotId}
        onHost={setHost}
      />
      {notice && (
        <p role="alert" className="text-secondary">
          {notice}
        </p>
      )}
      {uncertain && (
        <p role="status" className="text-secondary">
          {t('It may have been saved. Check your Drive.')}
        </p>
      )}
      {conflict && (
        <p role="alert" className="text-secondary">
          {t('The earlier copy changed. Save another one.')}
        </p>
      )}
      {destination === 'drive' && copyKeys.isError && (
        <p role="alert" className="text-secondary">
          {t('Check your connection and try again.')}
        </p>
      )}
      <FurtherActions
        teamId={teamId}
        destination={destination}
        uncertain={uncertain}
        conflict={conflict}
        savedId={sameCopy ? saved.id : undefined}
        busy={busy}
        canLeave={canLeave}
        ready={ready}
        onDrive={(another) => void toDrive(another)}
        onAgent={() => void toAgent()}
      />
    </div>
  )
}
