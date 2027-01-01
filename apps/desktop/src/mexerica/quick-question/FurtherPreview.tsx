import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { initialChecks, plainCarry } from './carry.ts'
import { DestinationFields } from './DestinationFields.tsx'
import { FailedRead } from './FailedRead.tsx'
import { FurtherActions } from './FurtherActions.tsx'
import { useFurtherBots } from './furtherBots.ts'
import { readFurther } from './furtherLeave.ts'
import { SourceChoices } from './SourceChoices.tsx'
import { useFurtherLeave } from './useFurtherLeave.ts'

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
  onLeft,
}: {
  teamId: string
  userId: string
  question: string
  answer: QuickQuestionAnswer
  initialExcerpt: string
  onBack: () => void
  onLeft?: () => void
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
  const [readingId, setReadingId] = useState<number>()
  const bots = useFurtherBots(teamId, userId)
  const sources = answer.sources
    .filter((source) => checked.has(source.id))
    .map((source) => {
      const read = Object.hasOwn(reads, source.id) ? reads[source.id] : undefined

      return read ? { ...source, reading: read.reading } : source
    })
  const text = plainCarry(question, excerpt, sources)
  const bot = bots.data?.find((row) => row.sessionId === botId)
  const leave = useFurtherLeave({
    teamId,
    userId,
    question,
    excerpt,
    text,
    sources,
    bot,
    draftKey: `${botId}\n${text}`,
    onLeft,
    onLost: () => setNotice(t('That chat is no longer yours. Choose another destination.')),
    onClear: () => setNotice(''),
  })
  const waiting = leave.busy || (destination === 'drive' && leave.saving)
  const canLeave = excerpt.trim().length > 0 && !waiting
  const ready =
    canLeave &&
    (destination === 'agent'
      ? Boolean(bot) && leave.drafted !== `${botId}\n${text}`
      : destination === 'drive' &&
        leave.copyKeysReady &&
        (!leave.chooseHost || Boolean(leave.host)))

  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])

  function toggle(id: number, on: boolean) {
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

    if (more)
      setReads((current) => ({
        ...current,
        [source.id]: more.lost
          ? {
              ...(current[source.id] ?? { version: 1, text: '', reading: source.reading }),
              lost: true,
            }
          : more,
      }))
    setReadingId(undefined)
  }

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
        disabled={leave.busy}
        onChange={(event) => setExcerpt(event.target.value)}
        className={`${fieldClass} min-w-0 resize-y p-2`}
      />
      <SourceChoices
        sources={answer.sources}
        checked={checked}
        reads={reads}
        readingId={readingId}
        disabled={leave.busy}
        onToggle={toggle}
        onRead={(source, token) => void readRest(source, token)}
        onAdd={(added) =>
          setExcerpt((current) =>
            current.endsWith(added) ? current : `${current.trimEnd()}\n\n${added}`,
          )
        }
      />
      <DestinationFields
        destination={destination}
        disabled={leave.busy}
        bots={bots.data ?? []}
        botsPending={bots.isPending}
        botsFailed={bots.isError}
        onRetryBots={() => void bots.refetch()}
        hostsFailed={leave.hostsError}
        onRetryHosts={leave.retryHosts}
        botId={botId}
        chooseHost={leave.chooseHost}
        hosts={leave.hosts}
        hostsPending={leave.hostsPending}
        host={leave.host}
        onDestination={(next) => {
          if (next !== destination) setNotice('')
          setDestination(next)
        }}
        onBot={(id) => {
          setNotice('')
          setBotId(id)
        }}
        onHost={leave.setHost}
      />
      {notice && (
        <p role="alert" className="text-secondary">
          {notice}
        </p>
      )}
      {leave.savedId && (
        <p role="status" className="text-secondary">
          {t('Saved to your Drive')}
        </p>
      )}
      {leave.uncertain && (
        <p role="status" className="text-secondary">
          {t('It may have been saved. Check your Drive.')}
        </p>
      )}
      {leave.conflict && (
        <p role="alert" className="text-secondary">
          {t('The earlier copy changed. Save another one.')}
        </p>
      )}
      {destination === 'drive' && leave.copyKeysError && (
        <FailedRead onRetry={leave.retryCopyKeys} />
      )}
      <FurtherActions
        teamId={teamId}
        destination={destination}
        uncertain={leave.uncertain}
        conflict={leave.conflict}
        savedId={leave.savedId}
        busy={waiting}
        canLeave={canLeave}
        ready={ready}
        canRetry={leave.canRetry}
        onLeft={onLeft}
        onDrive={(another) => void leave.toDrive(another)}
        onAgent={() => void leave.toAgent()}
      />
    </div>
  )
}
