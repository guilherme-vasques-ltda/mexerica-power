import { useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useClockPresentation } from '../clock-format/preference'

import { saidOn } from './answer-suggestion'

import type { AnswerSuggestion } from '../../../shared/mexerica/answer-suggestion'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentInputRequest } from '../../api/agent-types'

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
  const queryKey = queryKeys.answerSuggestion(teamId, sessionId, request.id, request.updatedAt)
  const { data: suggestion } = useQuery({
    queryKey,
    queryFn: () => window.api.agentAnswerSuggestion(sessionId, request.id, teamId),
    // Only an offer: the question reads and answers the same without it.
    retry: false,
    staleTime: 0,
  })

  if (!suggestion) return null
  const answer = answerText(suggestion)
  const mute = async (muted: boolean) => {
    setMuting(true)
    try {
      await window.api.agentMuteAnswerSuggestion(sessionId, request.id, teamId, muted)
      if (muted)
        toast.success(t('Berga won’t suggest an answer to this question.'), undefined, {
          action: { label: t('Undo'), onClick: () => void mute(false) },
        })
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
      <p className="selectable flex items-start gap-2 text-[13.5px] font-medium text-main">
        <History aria-hidden className="mt-0.5 size-4 shrink-0 text-tertiary" />
        <span className="min-w-0 break-words">{t('Berga suggests: {answer}', { answer })}</span>
      </p>
      <p className="selectable break-words text-[12.5px] leading-[18px] text-secondary">
        {t('You answered “{answer}” to “{question}” on {date}, in “{title}”.', {
          answer,
          question: suggestion.question,
          date: saidOn(suggestion.answeredAt),
          title: suggestion.title?.trim() || t('Untitled task'),
        })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={muting}
          onClick={() =>
            onAnswer({
              ...(suggestion.choices ? { choices: suggestion.choices } : { text: suggestion.text }),
              suggestedFrom: suggestion.requestId,
            })
          }
        >
          {t('Use this answer')}
        </Button>
        <Button variant="ghost" size="sm" disabled={muting} onClick={() => void mute(true)}>
          {t('Don’t suggest again')}
        </Button>
      </div>
    </section>
  )
}
