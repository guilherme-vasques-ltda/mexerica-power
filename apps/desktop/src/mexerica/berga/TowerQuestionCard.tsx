// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowLeft } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { answeredOnDevice, answerDecision } from '../../views/inbox/useInbox'

import type { TowerQuestion } from './tower-question'

/** Uses the same question identity in the full and compact Tower. */
export function TowerQuestionSlot({
  question,
  onSettled,
  onClose,
}: {
  question: TowerQuestion | undefined
  onSettled: () => void
  onClose?: () => void
}) {
  return (
    question && (
      <div className="space-y-2">
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>
            <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
            {t('Back')}
          </Button>
        )}
        <TowerQuestionCard
          key={JSON.stringify([
            question.teamId,
            question.sessionId,
            question.id,
            question.revision,
          ])}
          question={question}
          onSettled={onSettled}
        />
      </div>
    )
  )
}

function TowerQuestionCard({
  question,
  onSettled,
}: {
  question: TowerQuestion
  onSettled: () => void
}) {
  const [choice, select] = useState<string>()
  const [pending, setPending] = useState(false)
  const sending = useRef(false)

  async function answer() {
    if (!choice || sending.current || answeredOnDevice().has(question.id)) return
    sending.current = true
    setPending(true)
    try {
      const ok = await answerDecision(question.teamId, question.sessionId, question.id, {
        choices: [choice],
        revision: question.revision,
        answeredIn: 'inbox',
      })

      if (!ok) toast.error(t('Could not send your answer. Try again.'))
      onSettled()
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  return (
    <section
      aria-label={question.question}
      className="space-y-3 rounded-lg border border-line-control/70 p-3"
    >
      <div>
        <p className="text-xs text-secondary">{question.title}</p>
        <h3 className="text-[14px] font-semibold text-main">{question.question}</h3>
      </div>
      {question.body && (
        <p className="whitespace-pre-wrap break-words text-[13px] text-secondary">
          {question.body}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {question.options.map((option) => (
          <Button
            key={option}
            variant={choice === option ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={choice === option}
            disabled={pending}
            onClick={() => select(option)}
          >
            {option}
          </Button>
        ))}
      </div>
      <Button
        size="sm"
        variant="secondary"
        disabled={!choice || pending}
        onClick={() => void answer()}
      >
        {t('Send')}
      </Button>
    </section>
  )
}
