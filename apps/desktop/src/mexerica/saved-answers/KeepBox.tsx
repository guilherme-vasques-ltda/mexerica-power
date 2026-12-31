// "Where it applies": the choices under an answered question, and keeping or replacing there.
import { useState } from 'react'

import { SAVED_ANSWER_SCOPES } from '../../../shared/mexerica/saved-answers'
import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { neverForLine, placeChoice, placeLabel, whyNot } from './places'
import { useSavedAnswerWrite } from './queries'
import { answerText, sameValue } from './value'
import { WhereChoices } from './WhereChoices'

import type {
  KeepableQuestion,
  SavedAnswerScope,
  SavedAnswerValue,
} from '../../../shared/mexerica/saved-answers'

export type Kept = {
  id: string
  version: number
  scope: SavedAnswerScope
  place: string
  /** What the place held before, which Undo puts back. */
  previous?: SavedAnswerValue
}

function failure(error: unknown, agent: string | undefined) {
  const { code } = parseAtlasError(error)

  if (code === 'conflict' || code === 'not_found')
    return t('That place changed. Check it and try again.')
  if (code === 'forbidden') return t('You can’t keep answers there.')
  if (code === 'invalid_request') return t('This question is one you answer each time.')

  return agent
    ? t('Could not keep it. Your answer was already sent to {name}. Try again.', { name: agent })
    : t('Could not keep it. Your answer was already sent. Try again.')
}

function saveLabel(pending: boolean, replacing: boolean) {
  if (pending) return t('Keeping…')

  return replacing ? t('Replace answer') : t('Keep answer')
}

/** For a project or the team: the exact words that will be kept, and who will read them. */
function Preview({
  scope,
  project,
  question,
  body,
  answer,
}: {
  scope: 'project' | 'team'
  project: string | undefined
  question: string
  body: string | undefined
  answer: SavedAnswerValue
}) {
  let audience = t('Who will see it: everyone in the team.')

  if (scope === 'project')
    audience = project
      ? t('Who will see it: people with access to the {name} project.', { name: project })
      : t('Who will see it: people with access to this project.')

  return (
    <div className="mt-2 rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-[12.5px]">
      <div className="font-medium">{t('What will be kept')}</div>
      <p dir="auto" className="whitespace-pre-wrap break-words">
        {t('Question: {question}', { question })}
      </p>
      {body && (
        <p dir="auto" className="whitespace-pre-wrap break-words">
          {t('Details: {details}', { details: body })}
        </p>
      )}
      <p dir="auto" className="whitespace-pre-wrap break-words">
        {t('Answer: {answer}', { answer: answerText(answer) })}
      </p>
      <p className="mt-1 text-secondary">{audience}</p>
    </div>
  )
}

export function KeepBox({
  teamId,
  requestId,
  question,
  body,
  answer,
  places,
  onKept,
  onCancel,
}: {
  teamId: string
  requestId: string
  question: string
  body: string | undefined
  answer: SavedAnswerValue
  places: KeepableQuestion['places']
  onKept: (kept: Kept) => void
  onCancel: () => void
}) {
  const scopes = SAVED_ANSWER_SCOPES.filter((scope) => places[scope])
  const writable = scopes.filter((scope) => places[scope]?.canWrite)
  const [picked, setPicked] = useState<SavedAnswerScope | undefined>()
  const scope = picked && writable.includes(picked) ? picked : writable[0]
  const names = { agent: places.agent?.name, project: places.project?.name }
  const place = scope && places[scope]
  const saved = place?.saved
  const already = saved && sameValue(saved.answer, answer)
  const keep = useSavedAnswerWrite(teamId, async (into: SavedAnswerScope) => {
    const target = places[into]

    if (!target) throw new Error('No such place')
    const held = target.saved

    return held
      ? window.api.mexericaChangeSavedAnswer(teamId, held.id, { version: held.version, answer })
      : window.api.mexericaKeepAnswer(teamId, requestId, {
          scope: into,
          ...(into === 'agent' ? { agentSessionId: target.agentSessionId } : {}),
          ...(into === 'project' ? { projectId: target.projectId } : {}),
        })
  })

  if (!scope) return null
  const save = () =>
    keep.mutate(scope, {
      onSuccess: (row) =>
        onKept({
          id: row.id,
          version: row.version,
          scope,
          place: placeLabel(scope, names),
          ...(saved ? { previous: saved.answer } : {}),
        }),
    })

  return (
    <div className="mt-2 rounded-[10px] bg-surface-sunken px-3.5 py-3 text-[13px] text-main">
      <WhereChoices
        value={scope}
        onChange={(next) => {
          keep.reset()
          setPicked(next as SavedAnswerScope)
        }}
        choices={scopes.map((each) => {
          const off = !places[each]?.canWrite
          const choice = placeChoice(each, names)

          return {
            value: each,
            title: choice.title,
            detail: off ? whyNot(each) : choice.detail,
            disabled: off,
          }
        })}
      />
      {scope !== 'agent' && (
        <Preview
          scope={scope}
          project={names.project}
          question={question}
          body={body}
          answer={answer}
        />
      )}
      {saved && (
        <p dir="auto" role="status" className="mt-2 break-words text-[12.5px]">
          {already
            ? t('This answer is already kept there.')
            : t('Already kept there: “{answer}”. Saving replaces it.', {
                answer: answerText(saved.answer),
              })}
        </p>
      )}
      <p className="mt-2.5 text-[12px] text-tertiary">{neverForLine()}</p>
      {keep.isError && (
        <p role="alert" className="mt-2 text-status-danger">
          {failure(keep.error, names.agent)}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={keep.isPending || already} onClick={save}>
          {saveLabel(keep.isPending, Boolean(saved && !already))}
        </Button>
        <Button size="sm" variant="ghost" disabled={keep.isPending} onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}
