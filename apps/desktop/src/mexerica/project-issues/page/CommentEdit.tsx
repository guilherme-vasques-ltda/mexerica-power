import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { useBoard } from '../context'

import { withAddresses, withNames } from './text'
import { useComments } from './useComments'

import type { Comment, Person } from '../../../../shared/mexerica/project-issues/model'

export function CommentEdit({
  issueId,
  comment,
  people,
  onClose,
}: {
  issueId: string
  comment: Comment
  people: Person[]
  onClose: () => void
}) {
  const { at } = useBoard()
  const [text, setText] = useState(() => withNames(comment.body, people))
  const comments = useComments(at, issueId)
  const save = () => {
    if (!text.trim() || comments.isPending) return
    comments.mutate(
      {
        op: {
          kind: 'projectIssueCommentEdit',
          issueId,
          commentId: comment.id,
          body: withAddresses(text.trim(), people),
        },
        failed: t('Could not save'),
      },
      { onSuccess: onClose },
    )
  }

  return (
    <div>
      <textarea
        autoFocus
        rows={Math.min(8, text.split('\n').length + 1)}
        aria-label={t('Edit comment')}
        dir="auto"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          }
        }}
        className="w-full resize-none rounded-lg border border-line-control bg-surface-panel p-2 text-[13.5px] text-main outline-none focus:border-line-focus"
      />
      <div className="mt-1.5 flex gap-1.5">
        <Button size="sm" disabled={!text.trim() || comments.isPending} onClick={save}>
          {t('Save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}
