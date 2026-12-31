// Under an answered question: "use this answer next time", and what it became.
import { Bookmark } from 'lucide-react'
import { useContext, useRef, useState } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { memoryTabTarget } from '../memory-center/settings-route'
import { requestSettingsSection } from '../settings-link/openSettings'

import { KeepBox } from './KeepBox'
import {
  useHeld,
  useKeepableQuestion,
  useSavedAnswersOffered,
  useSavedAnswerWrite,
} from './queries'
import { answeredValue } from './value'

import type { SavedAnswerValue } from '../../../shared/mexerica/saved-answers'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { Kept } from './KeepBox'

/** Only a single plain preference question can ever be kept; the server decides the rest. */
export function KeepAnswerSlot({
  category,
  several,
  requestId,
  question,
  body,
  options,
  sent,
  recorded,
}: {
  category: string
  several: boolean
  requestId: string | undefined
  question: string
  body: string | undefined
  options: string[]
  sent: DecisionAnswer | undefined
  recorded: string | undefined
}) {
  const teamId = useContext(CardConversationContext)?.teamId
  const answer = answeredValue(options, sent, recorded)

  if (category !== 'preference' || several || !teamId || !requestId || !answer) return null

  return (
    <KeepAnswer
      teamId={teamId}
      requestId={requestId}
      question={question}
      body={body}
      answer={answer}
    />
  )
}

function KeepAnswer({
  teamId,
  requestId,
  question,
  body,
  answer,
}: {
  teamId: string
  requestId: string
  question: string
  body: string | undefined
  answer: SavedAnswerValue
}) {
  const userId = useCurrentUser()?.id ?? ''
  const offered = useSavedAnswersOffered(teamId).data === true
  const keepable = useKeepableQuestion(teamId, requestId, JSON.stringify(answer), offered)
  const [kept, setKept] = useHeld<Kept>(queryKeys.savedAnswerKept(teamId, userId, requestId))
  const [open, setOpen] = useState(false)
  const focusUndo = useRef(false)
  const focusBox = useRef(false)

  if (!offered) return null
  const data = keepable.data
  const untick = () => {
    focusBox.current = true
    setOpen(false)
  }

  if (kept)
    return (
      <KeptLine
        teamId={teamId}
        kept={kept}
        gone={Boolean(
          data?.canKeep && !keepable.isFetching && data.places[kept.scope]?.saved?.id !== kept.id,
        )}
        focusRef={focusUndo}
        onUndone={() => {
          focusBox.current = true
          setOpen(false)
          setKept(null)
        }}
      />
    )
  if (!data?.canKeep) return null

  return (
    <div
      className="ps-7 sm:ps-[50px]"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        untick()
      }}
    >
      <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-main">
        <Checkbox
          checked={open}
          onCheckedChange={(next) => setOpen(next)}
          ref={(node: HTMLElement | null) => {
            if (!node || !focusBox.current) return
            focusBox.current = false
            node.focus()
          }}
        />
        {t('Use this answer next time')}
      </label>
      {open && (
        <KeepBox
          teamId={teamId}
          requestId={requestId}
          question={question}
          body={body}
          answer={answer}
          places={data.places}
          onKept={(next) => {
            focusUndo.current = true
            setOpen(false)
            setKept(next)
          }}
          onCancel={untick}
        />
      )}
    </div>
  )
}

function KeptLine({
  teamId,
  kept,
  gone,
  focusRef,
  onUndone,
}: {
  teamId: string
  kept: Kept
  /** Changed or deleted somewhere else since. */
  gone: boolean
  focusRef: { current: boolean }
  onUndone: () => void
}) {
  const undo = useSavedAnswerWrite(teamId, async () => {
    const { id, version, previous } = kept

    if (previous)
      await window.api.mexericaChangeSavedAnswer(teamId, id, { version, answer: previous })
    else await window.api.mexericaDeleteSavedAnswer(teamId, id)
  })

  const [before, after] = t('Answer kept. Where it applies: {place}.', { place: '\u0000' }).split(
    '\u0000',
  )

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 ps-7 sm:ps-[50px] text-[12.5px] text-secondary">
      <Bookmark aria-hidden className="size-3.5 shrink-0 text-status-success" />
      <span role="status" className="min-w-0 break-words">
        {gone ? (
          t('This answer is no longer kept.')
        ) : (
          <>
            {before}
            <b dir="auto" className="font-medium text-main">
              {kept.place}
            </b>
            {after}
          </>
        )}
      </span>
      {!gone && (
        <Button
          size="sm"
          variant="ghost"
          disabled={undo.isPending}
          ref={(node: HTMLButtonElement | null) => {
            if (!node || !focusRef.current) return
            focusRef.current = false
            node.focus()
          }}
          onClick={() =>
            undo.mutate(undefined, {
              onSuccess: () => {
                onUndone()
                toast.success(t('The answer won’t be used next time.'))
              },
              onError: (error) =>
                toast.apiError(t('Could not undo'), error, {
                  fallback: t('Check your connection and try again.'),
                }),
            })
          }
        >
          {t('Undo')}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={() => requestSettingsSection(memoryTabTarget('saved-answers'))}
      >
        {t('View saved answers')}
      </Button>
    </div>
  )
}
