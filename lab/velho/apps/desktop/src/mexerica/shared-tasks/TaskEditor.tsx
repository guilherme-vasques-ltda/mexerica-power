import { useEffect, useId, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { BoardRequest } from './board'
import type { Recipient, TaskText } from './contract'

export function TextFields({
  text,
  setText,
}: {
  text: TaskText
  setText: (text: TaskText) => void
}) {
  return (
    <>
      <label className="block space-y-1">
        {t('Title')}
        <input
          className={`${fieldClass} h-9 w-full px-3`}
          required
          maxLength={160}
          value={text.title}
          onChange={(event) => setText({ ...text, title: event.target.value })}
        />
      </label>
      <label className="block space-y-1">
        {t('Description (optional)')}
        <textarea
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={3}
          maxLength={1000}
          value={text.description}
          onChange={(event) => setText({ ...text, description: event.target.value })}
        />
      </label>
    </>
  )
}

export function CreateTask({
  request,
  teamName,
  close,
  saved,
}: {
  request: BoardRequest
  teamName: string
  close: () => void
  saved: () => void
}) {
  const [text, setText] = useState<TaskText>({ title: '', description: '' })
  const [recipient, setRecipient] = useState('')
  const [people, setPeople] = useState<Recipient[] | null>(null)
  const [saving, setSaving] = useState(false)
  const recipientId = useId()
  const pending = useRef(false)
  const operation = useRef<{ body: string; key: string } | null>(null)
  const get = useRef(request)

  useEffect(() => {
    let active = true

    void get.current({ kind: 'recipients' }).then((response) => {
      if (!active) return
      const payload = response?.ok ? (response.value as { recipients?: Recipient[] }) : null

      setPeople(Array.isArray(payload?.recipients) ? payload.recipients : [])
    })

    return () => {
      active = false
    }
  }, [])
  const target = people?.find((person) => person.id === recipient)

  async function submit() {
    if (!target || !text.title.trim() || pending.current) return
    pending.current = true
    setSaving(true)
    const input = { ...text, assigneeId: target.id, joinedAt: target.joinedAt }
    const body = JSON.stringify(input)
    const key = operation.current?.body === body ? operation.current.key : crypto.randomUUID()

    operation.current = { body, key }
    const response = await request({ kind: 'create', body: { ...input, key } })

    pending.current = false
    setSaving(false)
    if (response?.ok && (response.value as { receipt?: { id?: unknown } })?.receipt?.id) saved()
    else if (response)
      toast.error(t('Could not assign the task. Check the recipient and try again.'))
  }

  return (
    <Modal
      open
      closeOnBackdrop={false}
      title={t('New shared task')}
      onClose={saving ? undefined : close}
      width={500}
    >
      <form
        className="space-y-4 px-5 pb-5 pt-2 text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <fieldset disabled={saving} className="space-y-4">
          <p className="text-secondary">{t('Team: {name}', { name: teamName })}</p>
          <TextFields text={text} setText={setText} />
          <div className="space-y-1">
            <label htmlFor={recipientId}>{t('Assignee')}</label>
            <AppSelect
              id={recipientId}
              value={recipient}
              onValueChange={setRecipient}
              placeholder={t('Choose a person')}
              options={(people ?? []).map(({ id, name }) => ({ value: id, label: name }))}
              triggerClassName="w-full"
              disabled={saving}
            />
          </div>
          {people?.length === 0 && <p>{t('No eligible teammates available.')}</p>}
          <p className="text-secondary">
            {t('Only you and the person you choose can see this task.')}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!target || !text.title.trim()}>
              {target ? t('Assign to {name}', { name: target.name }) : t('Assign task')}
            </Button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
