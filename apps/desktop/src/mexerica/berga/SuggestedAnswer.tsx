import { onlineManager, useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useClockPresentation } from '../clock-format/preference'

import { RequestPeriodEditor } from './RequestPeriodEditor'
import { saidOn } from './answer-suggestion'

import type { AnswerSuggestion } from '../../../shared/mexerica/answer-suggestion'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentInputRequest } from '../../api/agent-types'

const watchConnection = (changed: () => void) => onlineManager.subscribe(changed)
const connected = () => onlineManager.isOnline() && navigator.onLine
const requestDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })

const answerText = ({ choices, text }: AnswerSuggestion) => choices?.join(', ') ?? text ?? ''

/**
 * The answer the person already gave to this same question, where and when they gave it. Nothing is
 * sent until they confirm; "Don't suggest again" is the part that can be undone.
 */
export function SuggestedAnswer({
  teamId,
  sessionId,
  request,
  onAnswer,
}: {
  teamId: string
  sessionId: string
  request: AgentInputRequest
  onAnswer: (answer: DecisionAnswer) => void
}) {
  useClockPresentation()
  const [muting, setMuting] = useState(false)
  const [editing, setEditing] = useState<{ sourceId: string; text: string }>()
  const returnFocus = useRef(false)
  const queryKey = queryKeys.answerSuggestion(teamId, sessionId, request.id, request.updatedAt)
  const online = useSyncExternalStore(watchConnection, connected, connected)
  const {
    data: suggestion,
    isError,
    fetchStatus,
    isFetchedAfterMount,
  } = useQuery({
    queryKey,
    queryFn: () => window.api.agentAnswerSuggestion(sessionId, request.id, teamId),
    // Only an offer: the question reads and answers the same without it.
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  })

  if (!online || !isFetchedAfterMount || fetchStatus !== 'idle' || isError) return null
  const fromRequest = suggestion && 'source' in suggestion
  const sourceId =
    fromRequest && Number.isFinite(Date.parse(suggestion.answeredAt))
      ? suggestion.requestId
      : undefined

  // Revalidation hides the editor while reading, then keeps the draft only for this exact offer.
  if (editing && editing.sourceId !== sourceId) setEditing(undefined)
  if (!suggestion || (fromRequest && !sourceId)) return null
  const answer = answerText(suggestion)
  const cardRevision = fromRequest ? { revision: request.revision ?? 0 } : {}
  const edit = editing?.sourceId === sourceId ? editing : undefined
  const send = (value: DecisionAnswer) =>
    onAnswer({ ...value, ...cardRevision, suggestedFrom: suggestion.requestId })
  const mute = async (muted: boolean) => {
    setMuting(true)
    try {
      await window.api.agentMuteAnswerSuggestion(
        sessionId,
        request.id,
        teamId,
        muted,
        ...(fromRequest ? [suggestion.requestId] : []),
      )
      if (muted)
        toast.success(
          fromRequest ? t('Hidden') : t('Berga won’t suggest an answer to this question.'),
          undefined,
          {
            action: { label: t('Undo'), onClick: () => void mute(false) },
          },
        )
      await queryClient.invalidateQueries({ queryKey })
    } catch (error) {
      toast.apiError(t('Could not change this suggestion'), error)
    } finally {
      setMuting(false)
    }
  }

  return (
    <section
      aria-label={t('Berga suggests: {answer}', { answer })}
      className="mt-4 flex flex-col gap-2 rounded-xl bg-surface-sunken px-4 py-3"
    >
      <p className="selectable flex items-start gap-2 text-[13px] font-medium text-main">
        <History aria-hidden className="mt-0.5 size-4 shrink-0 text-tertiary" />
        <span className="min-w-0 break-words">{t('Berga suggests: {answer}', { answer })}</span>
      </p>
      <p className="selectable break-words text-[12px] leading-[18px] text-secondary">
        {fromRequest
          ? t('From your request on {date}', {
              date: requestDate.format(new Date(suggestion.answeredAt)),
            })
          : t('You answered “{answer}” to “{question}” on {date}, in “{title}”.', {
              answer,
              question: suggestion.question,
              date: saidOn(suggestion.answeredAt),
              title: suggestion.title?.trim() || t('Untitled task'),
            })}
      </p>
      {fromRequest && (
        <blockquote
          dir="auto"
          className="selectable whitespace-pre-wrap break-words text-[13px] text-main"
        >
          {suggestion.citation}
        </blockquote>
      )}
      {edit ? (
        <RequestPeriodEditor
          draft={edit.text}
          onChange={(text) => setEditing({ ...edit, text })}
          onCancel={() => {
            returnFocus.current = true
            setEditing(undefined)
          }}
          onConfirm={(text) => send({ text, editedSuggestion: true })}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={muting}
            onClick={() =>
              send(suggestion.choices ? { choices: suggestion.choices } : { text: suggestion.text })
            }
          >
            {t('Use this answer')}
          </Button>
          {fromRequest && (
            <Button
              variant="ghost"
              size="sm"
              disabled={muting}
              ref={(node) => {
                if (node && returnFocus.current) {
                  returnFocus.current = false
                  node.focus()
                }
              }}
              onClick={() => setEditing({ sourceId: suggestion.requestId, text: answer })}
            >
              {t('Edit answer')}
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={muting} onClick={() => void mute(true)}>
            {fromRequest ? t('Hide') : t('Don’t suggest again')}
          </Button>
        </div>
      )}
    </section>
  )
}
