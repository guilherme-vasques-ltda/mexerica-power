import { useState } from 'react'

import { SAVED_ANSWER_SCOPES, SAVED_ANSWER_TEXT_MAX } from '../../../shared/mexerica/saved-answers'
import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { MODAL_FOOTER_CLASS } from '../dialog/ModalLayout'
import { useServerProject } from '../projects/queries'

import { neverForLine, placeChoice, whyNot } from './places'
import { useSavedAnswerWrite } from './queries'
import { sameValue } from './value'
import { Choices, WhereChoices } from './WhereChoices'

import type {
  SavedAnswer,
  SavedAnswerChange,
  SavedAnswerScope,
} from '../../../shared/mexerica/saved-answers'

const OTHER = 'other'

/** The Agent and the project of the conversation the dialog was opened from. */
export type Here = { agent?: { sessionId: string; name: string }; projectId?: string }

/**
 * Change what was answered and where it applies. A kept answer does not say which Agent or project
 * it came from: it can stay where it is, go to the team, or go to the ones of `here`.
 */
export function ChangeAnswerDialog({
  teamId,
  row,
  here,
  onClose,
}: {
  teamId: string
  row: SavedAnswer
  here?: Here
  onClose: () => void
}) {
  const role = useTeamRole(teamId)
  const { project } = useServerProject(teamId, row.projectId ?? here?.projectId ?? '')
  const [choices, setChoices] = useState(row.answer.choices ?? [])
  const [other, setOther] = useState(row.answer.text !== undefined)
  const [text, setText] = useState(row.answer.text ?? '')
  const [scope, setScope] = useState<SavedAnswerScope>(row.scope)
  const written = row.options.length === 0 || other
  const answer = written ? { text: text.trim() } : { choices }
  const ready = written ? text.trim().length > 0 : choices.length > 0
  const names = { agent: row.agentName ?? here?.agent?.name, project: project?.name }
  const places = SAVED_ANSWER_SCOPES.filter(
    (each) =>
      each === row.scope ||
      each === 'team' ||
      (each === 'agent' ? Boolean(here?.agent) : Boolean(here?.projectId && project)),
  )
  const offLimits = (each: SavedAnswerScope) => {
    if (each === row.scope) return false
    if (each === 'team') return role === 'VIEWER'

    return each === 'project' && !project?.canEdit
  }
  const whereTo = (to: SavedAnswerScope) => ({
    scope: to,
    ...(to === 'agent' ? { agentSessionId: here?.agent?.sessionId } : {}),
    ...(to === 'project' ? { projectId: here?.projectId } : {}),
  })
  const write = useSavedAnswerWrite(teamId, (change: SavedAnswerChange) =>
    window.api.mexericaChangeSavedAnswer(teamId, row.id, change),
  )

  const save = () => {
    const answerChanged = !sameValue(answer, row.answer)

    if (!answerChanged && scope === row.scope) return onClose()
    write.mutate(
      {
        version: row.version,
        ...(answerChanged ? { answer } : {}),
        ...(scope !== row.scope ? { where: whereTo(scope) } : {}),
      },
      {
        onSuccess: () => {
          toast.success(t('Answer saved.'))
          onClose()
        },
        onError: (error) => {
          const { code } = parseAtlasError(error)

          if (code === 'conflict' || code === 'not_found') {
            toast.error(t('This answer changed. Check it and try again.'))
            onClose()
          } else if (code === 'invalid_request')
            toast.error(t('Could not save the answer'), neverForLine())
          else
            toast.apiError(t('Could not save the answer'), error, {
              fallback: t('Check your connection and try again.'),
            })
        },
      },
    )
  }
  const writtenBox = (
    <textarea
      aria-label={t('Answer')}
      dir="auto"
      rows={3}
      maxLength={SAVED_ANSWER_TEXT_MAX}
      value={text}
      onChange={(event) => setText(event.target.value)}
      className="w-full resize-y rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-[13px] text-main outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
    />
  )

  return (
    <Modal
      open
      onClose={write.isPending ? undefined : onClose}
      title={t('Change answer')}
      description={<span dir="auto">{row.question}</span>}
      footer={
        <div className={MODAL_FOOTER_CLASS}>
          <Button size="sm" variant="ghost" disabled={write.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!ready || write.isPending} onClick={save}>
            {write.isPending ? t('Saving…') : t('Save answer')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 px-5 py-2 text-[13px] text-main">
        {row.body && (
          <p dir="auto" className="whitespace-pre-wrap break-words text-secondary">
            {t('Details: {details}', { details: row.body })}
          </p>
        )}
        {row.options.length === 0 && (
          <div>
            <div className="mb-1 font-medium">{t('Answer')}</div>
            {writtenBox}
          </div>
        )}
        {row.options.length > 0 && !row.multiSelect && (
          <Choices
            legend={t('Answer')}
            value={other ? OTHER : String(row.options.indexOf(choices[0] ?? ''))}
            onChange={(next) => {
              setOther(next === OTHER)
              if (next !== OTHER) setChoices([row.options[Number(next)]])
            }}
            choices={[
              ...row.options.map((option, index) => ({ value: String(index), title: option })),
              ...(row.answer.text !== undefined
                ? [{ value: OTHER, title: t('Another answer') }]
                : []),
            ]}
          />
        )}
        {row.options.length > 0 && row.multiSelect && (
          <div>
            <div className="mb-1 font-medium">{t('Answer')}</div>
            {row.options.map((option) => (
              <label key={option} className="flex cursor-pointer items-start gap-2.5 py-1.5">
                <Checkbox
                  checked={!other && choices.includes(option)}
                  onCheckedChange={(on) => {
                    setOther(false)
                    setChoices((now) =>
                      on ? [...now, option] : now.filter((each) => each !== option),
                    )
                  }}
                />
                <span dir="auto" className="min-w-0 break-words">
                  {option}
                </span>
              </label>
            ))}
          </div>
        )}
        {row.options.length > 0 && other && writtenBox}
        <WhereChoices
          value={scope}
          onChange={(next) => setScope(next as SavedAnswerScope)}
          choices={places.map((each) => {
            const off = offLimits(each)
            const choice = placeChoice(each, names)

            return {
              value: each,
              title: choice.title,
              detail: off ? whyNot(each) : choice.detail,
              disabled: off,
            }
          })}
        />
      </div>
    </Modal>
  )
}
