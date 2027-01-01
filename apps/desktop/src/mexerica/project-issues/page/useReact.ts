// Adding a reaction, or taking back one's own.
import { t } from '../../../i18n'
import { useBoard } from '../context'

import { emojiOf, REACTIONS } from './text'
import { useComments } from './useComments'

import type { Comment } from '../../../../shared/mexerica/project-issues/model'

export function useReact(issueId: string, comment: Comment) {
  const { at, meta, canWrite } = useBoard()
  const comments = useComments(at, issueId)

  return (emoji: string) => {
    if (!canWrite) return
    const mine = comment.reactions.find(
      (each) => each.user?.id === meta?.viewer.id && emojiOf(each.emoji) === emoji,
    )

    comments.mutate({
      op: mine
        ? {
            kind: 'projectIssueUnreact',
            issueId,
            commentId: comment.id,
            reactionId: mine.id,
          }
        : {
            kind: 'projectIssueReact',
            issueId,
            commentId: comment.id,
            id: crypto.randomUUID(),
            emoji: REACTIONS.find((each) => each.emoji === emoji)?.name ?? emoji,
          },
      failed: t('Could not save'),
    })
  }
}
