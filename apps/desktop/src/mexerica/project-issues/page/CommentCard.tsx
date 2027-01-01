// One comment with its replies and reactions.
import { Pencil, Reply, SmilePlus } from 'lucide-react'
import { useState } from 'react'

import { MessageResponse } from '../../../components/agent/MessageResponse'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { useBoard } from '../context'
import { PersonMark } from '../marks'
import { Picker } from '../Picker'

import { CommentBox } from './CommentBox'
import { CommentEdit } from './CommentEdit'
import { Reactions } from './Reactions'
import { emojiOf, REACTIONS, withNames } from './text'
import { useReact } from './useReact'
import { when } from './words'

import type { Comment, Person } from '../../../../shared/mexerica/project-issues/model'

export const AgentChip = () => (
  <span className="whitespace-nowrap rounded-md bg-state-selected px-1.5 py-px text-[11.5px] font-semibold text-link">
    {t('Agent')}
  </span>
)

function Body({ comment, people }: { comment: Comment; people: Person[] }) {
  const { at } = useBoard()

  return (
    <div dir="auto" className="min-w-0">
      <MessageResponse teamId={at.teamId} disableRawHtml disableDiagrams>
        {withNames(comment.body, people)}
      </MessageResponse>
    </div>
  )
}

function One({
  issueId,
  comment,
  people,
  onReply,
  size,
}: {
  issueId: string
  comment: Comment
  people: Person[]
  onReply?: () => void
  size: number
}) {
  const { meta, canWrite } = useBoard()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState<Element>()
  const react = useReact(issueId, comment)
  const author = comment.user?.name ?? t('Linear')
  const own = canWrite && comment.user?.id === meta?.viewer.id

  return (
    <>
      <header className="flex min-h-8 items-center gap-2 text-[13px]">
        <PersonMark person={comment.user} size={size} />
        <b className="truncate font-semibold text-main">{author}</b>
        {comment.agent && <AgentChip />}
        <time
          dateTime={comment.createdAt}
          className="whitespace-nowrap text-[12.5px] text-tertiary"
        >
          {when(comment.createdAt)}
          {comment.updatedAt > comment.createdAt && ` · ${t('edited')}`}
        </time>
        <span className="flex-1" />
        {canWrite && (
          <IconButton
            label={t('React')}
            icon={<SmilePlus aria-hidden />}
            onClick={(event) => setPicking(event.currentTarget)}
          />
        )}
        {canWrite && onReply && (
          <IconButton label={t('Reply')} icon={<Reply aria-hidden />} onClick={onReply} />
        )}
        {own && (
          <IconButton
            label={t('Edit comment')}
            icon={<Pencil aria-hidden />}
            onClick={() => setEditing(true)}
          />
        )}
      </header>
      {editing ? (
        <CommentEdit
          issueId={issueId}
          comment={comment}
          people={people}
          onClose={() => setEditing(false)}
        />
      ) : (
        <Body comment={comment} people={people} />
      )}
      <Reactions comment={comment} onToggle={react} />
      {picking && (
        <Picker
          anchor={picking}
          label={t('React')}
          choices={REACTIONS.map(({ name, emoji }) => ({ value: name, label: emoji }))}
          onClose={() => setPicking(undefined)}
          onPick={(name) => {
            setPicking(undefined)
            react(emojiOf(name))
          }}
        />
      )}
    </>
  )
}

export function CommentCard({
  issueId,
  comment,
  replies,
  people,
}: {
  issueId: string
  comment: Comment
  replies: Comment[]
  people: Person[]
}) {
  const [replying, setReplying] = useState(false)

  return (
    <article
      aria-label={t('Comment by {name}', { name: comment.user?.name ?? t('Linear') })}
      className={`relative rounded-xl border border-line-control bg-surface-raised px-3 pb-3 pt-2 ${comment.agent ? 'border-s-[3px] border-s-status-attention' : ''}`}
    >
      <One
        issueId={issueId}
        comment={comment}
        people={people}
        size={24}
        onReply={() => setReplying(true)}
      />
      {replies.length > 0 && (
        <div className="mt-2.5 grid gap-2.5 border-t border-line-control/60 pt-2.5">
          {replies.map((reply) => (
            <div key={reply.id} className="ps-3">
              <One issueId={issueId} comment={reply} people={people} size={20} />
            </div>
          ))}
        </div>
      )}
      {replying && (
        <div className="mt-2.5">
          <CommentBox
            issueId={issueId}
            parentId={comment.id}
            people={people}
            placeholder={t('Reply to {name}', { name: comment.user?.name ?? t('Linear') })}
            send={t('Reply')}
            onSent={() => setReplying(false)}
            onCancel={() => setReplying(false)}
          />
        </div>
      )}
    </article>
  )
}
