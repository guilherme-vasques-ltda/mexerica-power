import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { QuestionAnswer } from './QuestionAnswer'
import { TextFields } from './TaskEditor'
import { closed, date, status } from './presentation'

import type { BoardRequest } from './board'
import type { SharedTask, TaskAction, TaskText } from './contract'

export function TaskDetail({
  item,
  write,
  request,
  back,
  report,
}: {
  item: SharedTask
  write: boolean
  request: BoardRequest
  back: () => void
  report: (message: string) => void
}) {
  const [text, setText] = useState<TaskText>(() => ({
    title: item.title,
    description: item.description,
  }))
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const operation = useRef<{ body: string; key: string } | null>(null)
  const requestRef = useRef(request)
  const { id, revision } = item

  useEffect(() => {
    if (write && item.unseen)
      void requestRef.current({ kind: 'seen', id, body: { version: revision } })
  }, [id, item.unseen, revision, write])

  const sender = item.side === 'sent'
  const open = !closed(item)
  const identifier = (side: 'sender' | 'assignee' | 'system') =>
    side === 'system' ? t('System') : (item[side] ?? t('Team member'))

  async function change(action: TaskAction, answer?: number) {
    if (pending.current) return
    setSaving(true)
    pending.current = true
    const input = {
      action,
      revision,
      ...(action === 'edit' ? { text } : {}),
      ...(answer === undefined ? {} : { answer }),
    }
    const body = JSON.stringify(input)
    const key = operation.current?.body === body ? operation.current.key : crypto.randomUUID()

    operation.current = { body, key }
    const response = await request({ kind: 'change', id, body: { ...input, key } })

    pending.current = false
    setSaving(false)
    if (response?.ok) {
      setEditing(false)
      setConfirming(false)
    } else if (action === 'answer' && response) {
      toast.error(t('Could not send your answer'))
    } else if (response && response.status !== 404) {
      report(t('The task changed or is no longer available. Review its current state.'))
    }
  }

  return (
    <article className="space-y-4 rounded-lg border border-line p-4">
      <Button variant="ghost" size="sm" onClick={back}>
        {t('Back to list')}
      </Button>
      <h2 className="break-words text-lg font-semibold">{item.title}</h2>
      <p className="text-secondary">
        {status(item)} · <time dateTime={item.updatedAt}>{date(item.updatedAt)}</time>
      </p>
      <p>{t('Assigned by {name}', { name: identifier('sender') })}</p>
      <p>{t('Assigned to {name}', { name: identifier('assignee') })}</p>
      {item.description && <p className="whitespace-pre-wrap break-words">{item.description}</p>}
      {item.question?.answer != null && (
        <p>
          {t('Answered: {answer}', {
            answer:
              item.question.field.kind === 'number'
                ? `${item.question.answer} ${item.question.field.unit}`
                : item.question.field.options[item.question.answer],
          })}
        </p>
      )}
      {write && open && item.question && !sender && (
        <QuestionAnswer
          field={item.question.field}
          disabled={saving}
          send={(value) => void change('answer', value)}
        />
      )}
      {write && open && (!item.question || sender) && (
        <div className="flex flex-wrap gap-2">
          {sender ? (
            <>
              {item.status === 'todo' && !item.question && (
                <Button variant="secondary" disabled={saving} onClick={() => setEditing(true)}>
                  {t('Edit')}
                </Button>
              )}
              <Button variant="secondary" disabled={saving} onClick={() => setConfirming(true)}>
                {t('Cancel task')}
              </Button>
            </>
          ) : (
            <>
              {item.status === 'todo' && (
                <Button variant="secondary" disabled={saving} onClick={() => void change('start')}>
                  {t('Start task|shared-task')}
                </Button>
              )}
              <Button disabled={saving} onClick={() => void change('complete')}>
                {t('Complete task')}
              </Button>
            </>
          )}
        </div>
      )}
      <h3 className="font-medium">{t('History')}</h3>
      <ul className="space-y-1 text-sm text-secondary">
        {item.history.map((event, index) => (
          <li key={`${event.at}:${index}`}>
            {
              {
                create: t('Task assigned'),
                answer: t('Answer sent'),
                edit: t('Details updated'),
                start: t('Task started'),
                complete: t('Task completed'),
                cancel: t('Task cancelled'),
                participant_unavailable: t('Participant unavailable'),
              }[event.type]
            }{' '}
            · {identifier(event.by)} · <time dateTime={event.at}>{date(event.at)}</time>
          </li>
        ))}
      </ul>
      {write && editing && open && (
        <Modal
          open
          closeOnBackdrop={false}
          title={t('Edit task details')}
          onClose={saving ? undefined : () => setEditing(false)}
        >
          <form
            className="space-y-4 px-5 pb-5 pt-2"
            onSubmit={(event) => {
              event.preventDefault()
              void change('edit')
            }}
          >
            <fieldset className="space-y-4" disabled={saving}>
              <TextFields text={text} setText={setText} />
              <Button type="submit" disabled={!text.title.trim()}>
                {t('Save')}
              </Button>
            </fieldset>
          </form>
        </Modal>
      )}
      {write && confirming && open && (
        <Modal
          open
          title={t('Cancel task')}
          onClose={saving ? undefined : () => setConfirming(false)}
        >
          <div className="space-y-4 px-5 pb-5 pt-2">
            <p>{t('Cancelling closes this task for both people.')}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={() => setConfirming(false)}>
                {t('Keep task')}
              </Button>
              <Button variant="destructive" disabled={saving} onClick={() => void change('cancel')}>
                {t('Cancel task')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </article>
  )
}
