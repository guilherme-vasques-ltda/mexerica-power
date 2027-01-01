// A box for a comment or a reply. The text stays until Linear has it.
import { AtSign } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { inputGroupControlClass, InputGroup } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { useBoard } from '../context'
import { PersonMark } from '../marks'
import { Picker } from '../Picker'

import { draftOf, dropDraft, keepDraft } from './drafts'
import { withAddresses } from './text'
import { useComments } from './useComments'

import type { Person } from '../../../../shared/mexerica/project-issues/model'

export function CommentBox({
  issueId,
  parentId,
  people,
  placeholder,
  send,
  onSent,
  onCancel,
}: {
  issueId: string
  parentId?: string
  people: Person[]
  placeholder: string
  /** The word on the button. */
  send: string
  onSent?: () => void
  onCancel?: () => void
}) {
  const { at } = useBoard()
  const key = [at.teamId, at.userId, at.projectId, issueId, parentId ?? ''].join(':')
  const [draft, setDraft] = useState(() => draftOf(key))
  const [failed, setFailed] = useState(false)
  const [mention, setMention] = useState<Element>()
  const field = useRef<HTMLTextAreaElement>(null)
  const comments = useComments(at, issueId)
  const write = (text: string) => {
    const next = { ...draft, text }

    keepDraft(key, next)
    setDraft(next)
  }
  const submit = () => {
    const body = draft.text.trim()

    if (!body || comments.isPending) return
    setFailed(false)
    comments.mutate(
      {
        op: {
          kind: 'projectIssueComment',
          issueId,
          id: draft.id,
          body: withAddresses(body, people),
          ...(parentId && { parentId }),
        },
        failed: t('Could not comment'),
      },
      {
        onSuccess: () => {
          dropDraft(key)
          setDraft(draftOf(key))
          onSent?.()
        },
        onError: () => setFailed(true),
      },
    )
  }

  return (
    <div>
      <InputGroup className="flex items-end gap-1.5 rounded-xl border border-line-control bg-surface-raised px-2 py-1.5">
        <textarea
          ref={field}
          rows={Math.min(5, draft.text.split('\n').length)}
          autoFocus={Boolean(parentId)}
          aria-label={placeholder}
          placeholder={placeholder}
          dir="auto"
          value={draft.text}
          onChange={(event) => {
            const text = event.target.value

            write(text)
            if (/(^|\s)@$/.test(text) && people.length) setMention(event.target)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              submit()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              if (onCancel) onCancel()
              else event.currentTarget.blur()
            }
          }}
          className={`min-h-7 min-w-0 flex-1 resize-none px-1 text-[13.5px] leading-7 text-main placeholder:text-tertiary ${inputGroupControlClass}`}
        />
        {people.length > 0 && (
          <IconButton
            label={t('Mention someone')}
            icon={<AtSign aria-hidden />}
            onClick={() => setMention(field.current ?? undefined)}
          />
        )}
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
        <Button size="sm" disabled={!draft.text.trim() || comments.isPending} onClick={submit}>
          {comments.isPending ? t('Sending…') : send}
        </Button>
      </InputGroup>
      {failed && (
        <p role="alert" className="mt-1 text-[12.5px] text-status-danger">
          {t('Not sent. Your text is still here.')}
        </p>
      )}
      {mention && (
        <Picker
          anchor={mention}
          label={t('Mention someone')}
          choices={people.map((person) => ({
            value: person.id,
            label: person.name,
            icon: <PersonMark person={person} />,
          }))}
          onClose={() => setMention(undefined)}
          onPick={(value) => {
            const person = people.find((each) => each.id === value)!

            write(`${draft.text.replace(/@$/, '').replace(/(\S)$/, '$1 ')}@${person.name} `)
            setMention(undefined)
            field.current?.focus()
          }}
        />
      )}
    </div>
  )
}
