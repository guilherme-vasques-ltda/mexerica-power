import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { Field, formatTime, fromLocal, Target, toLocal } from './fields'

import type { Change, Choice, Journal } from '../../../../shared/mexerica/council-decision'

export type FormProps = { data: Journal; review: (change: Change) => void }

export function RecordForm({ data, review }: FormProps) {
  const current = data.history[0]?.version === data.version ? data.history[0] : undefined
  const [draft, setDraft] = useState<Choice>({
    decision: current?.decision ?? '',
    reason: current?.reason,
    responsible: current?.responsible,
    due: toLocal(current?.due),
    reconsider: current?.reconsider,
    execution: current?.execution,
    expected: current?.expected,
  })
  const fields = [
    ['decision', t('Decision')],
    ['reason', t('Reason')],
    ['responsible', t('Assignee')],
    ['due', t('Deadline')],
    ['reconsider', t('What would change the choice?')],
    ['expected', t('Expected result')],
    ['execution', t('What was done')],
  ] as const

  return (
    <>
      {fields.map(([key, label]) => (
        <Field
          key={key}
          label={label}
          value={draft[key]}
          date={key === 'due'}
          change={(value) => setDraft({ ...draft, [key]: value.trim() ? value : undefined })}
        />
      ))}
      <Button
        disabled={!draft.decision?.trim()}
        onClick={() =>
          review({
            action: 'record',
            confirmed: true,
            choice: { ...draft, due: fromLocal(draft.due ?? '') },
          })
        }
      >
        {t('Review')}
      </Button>
    </>
  )
}

export function PublishForm({ data, review }: FormProps) {
  const publication = data.publication
  const [target, setTarget] = useState(publication ? 'p' + publication.projectId : '')
  const [text, setText] = useState(publication?.text ?? data.history[0]?.decision ?? '')
  const project = data.projects.find((p) => 'p' + p.id === target)
  if (publication === null) return <p>{t('Unavailable')}</p>
  return (
    <>
      {publication ? (
        <p>{project?.name}</p>
      ) : (
        <Target mode="publish" data={data} value={target} pick={setTarget} />
      )}
      <Field
        label={t('Everyone with project access will see this text.')}
        value={text}
        change={setText}
      />
      <Button
        disabled={!project || !text.trim()}
        onClick={() =>
          project &&
          review({
            action: 'publish',
            confirmed: true,
            projectId: project.id,
            revision: project.revision,
            noteVersion: publication?.version,
            text: text.trim(),
          })
        }
      >
        {t('Review')}
      </Button>
    </>
  )
}

export function WatchForm({ data, review }: FormProps) {
  const [target, pick] = useState('date')
  const [date, setDate] = useState('')
  const [until, setUntil] = useState('')
  const minutes = data.minutes
  if (!minutes) return <p>{t('Paused')}</p>
  const valid =
    target &&
    Date.parse(until) > Date.now() &&
    (target !== 'date' || (Date.parse(date) > Date.now() && Date.parse(date) < Date.parse(until)))
  return (
    <>
      <p>{t('The Director checks every {n} minutes, even with the app closed.', { n: minutes })}</p>
      <Target mode="watch" data={data} value={target} pick={pick} />
      {target === 'date' ? (
        <Field label={t('Date')} date value={date} change={setDate} />
      ) : (
        <p>{t('When the task finishes')}</p>
      )}
      <Field label={t('Until')} date value={until} change={setUntil} />
      <Button
        disabled={!valid}
        onClick={() =>
          review({
            action: 'watch',
            confirmed: true,
            minutes,
            condition:
              target === 'date'
                ? { kind: 'date', at: fromLocal(date)! }
                : { kind: 'task', sessionId: target.slice(1) },
            until: fromLocal(until)!,
          })
        }
      >
        {t('Review')}
      </Button>
    </>
  )
}

export function LessonForm({ data, review }: FormProps) {
  const [target, pick] = useState('')
  const [observed, observe] = useState('')
  const [factors, consider] = useState('')
  const [words, word] = useState(data.history[0]?.expected?.slice(0, 240) ?? '')
  const [meaning, teach] = useState('')
  const project = data.projects.find((row) => 'p' + row.id === target)
  const destination = project
    ? { projectId: project.id, revision: project.revision }
    : target.startsWith('t')
      ? { sessionId: target.slice(1) }
      : undefined
  const valid =
    destination &&
    observed.trim() &&
    words.trim().length >= 4 &&
    meaning.trim().length >= 10 &&
    (observed + factors).length < 500
  return (
    <>
      <p>
        {t('Expected result')} · {data.history[0]?.expected}
      </p>
      <Field label={t('What happened')} value={observed} change={observe} />
      <Field
        label={t('Other changes can make the cause uncertain.')}
        value={factors}
        change={consider}
      />
      <Target mode="learn" data={data} value={target} pick={pick} />
      <Field label={t('Expected result')} value={words} change={word} limit={240} />
      <Field label={t('New lesson')} value={meaning} change={teach} limit={240} />
      <Button
        disabled={!valid}
        onClick={() =>
          destination &&
          review({
            action: 'learn',
            confirmed: true,
            target: destination,
            observed,
            factors: factors.trim() || undefined,
            words,
            meaning,
          })
        }
      >
        {t('Review')}
      </Button>
    </>
  )
}

export function Preview({ data, change }: { data: Journal; change: Change }) {
  const projectName = (id: string) => data.projects.find((row) => row.id === id)?.name
  const taskName = (id: string) =>
    data.tasks.find((row) => row.id === id)?.title + ' · ' + id.slice(-6)
  switch (change.action) {
    case 'watch':
      return (
        <>
          <p>
            {t('The Director checks every {n} minutes, even with the app closed.', {
              n: change.minutes,
            })}
          </p>
          <p>
            {change.condition.kind === 'task'
              ? t('When the task finishes') + ' · ' + taskName(change.condition.sessionId)
              : formatTime(change.condition.at)}
          </p>
          <p>
            {t('Until')} · {formatTime(change.until)}
          </p>
        </>
      )
    case 'publish':
      return (
        <>
          <p>
            {projectName(change.projectId)} ·{' '}
            {t('Everyone with project access will see this text.')}
          </p>
          <blockquote dir="auto">{change.text}</blockquote>
        </>
      )
    case 'learn':
      return (
        <>
          <p>
            {t('Only you')} · {t('Lessons')} ·{' '}
            {'projectId' in change.target
              ? projectName(change.target.projectId)
              : taskName(change.target.sessionId)}
          </p>
          <p>
            {change.words} → {change.meaning}
          </p>
          <p>
            {t('Evidence')} · {change.observed}
          </p>
          {change.factors && (
            <p>
              {change.factors} · {t('Other changes can make the cause uncertain.')}
            </p>
          )}
        </>
      )
    case 'record':
      return (
        <>
          <p>{t('Only you')}</p>
          <ChoiceView choice={change.choice} />
        </>
      )
    case 'clear':
      return <p>{t('Clear private decisions? Project notes and lessons stay separate.')}</p>
    case 'dismiss':
      return (
        <p>
          {t('Dismiss')} · {t('Reminder')}
        </p>
      )
  }
}

export function ChoiceView({ choice }: { choice: Choice }) {
  return (
    <>
      <p>
        {t('Decision')} · {choice.decision}
      </p>
      {choice.reason && (
        <p>
          {t('Reason')} · {choice.reason}
        </p>
      )}
      {choice.responsible && (
        <p>
          {t('Assignee')} · {choice.responsible}
        </p>
      )}
      {choice.due && (
        <p>
          {t('Deadline')} · {formatTime(choice.due)}
        </p>
      )}
      {choice.reconsider && (
        <p>
          {t('What would change the choice?')} · {choice.reconsider}
        </p>
      )}
      {choice.expected && (
        <p>
          {t('Expected result')} · {choice.expected}
        </p>
      )}
      <p>
        {t('What was done')} · {choice.execution || '—'}
      </p>
    </>
  )
}
