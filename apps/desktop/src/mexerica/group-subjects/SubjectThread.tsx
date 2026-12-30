import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { SubjectScope } from '../../../shared/mexerica/group-subjects'

export function SubjectThread({
  scope,
  userId,
  canWrite,
}: {
  scope: SubjectScope
  userId: string
  canWrite: boolean
}) {
  const [text, setText] = useState('')
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  const queryKey = queryKeys.subjectMessages(scope.teamId, userId, scope.channelId, scope.subjectId)
  const client = useQueryClient()
  const read = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => window.api.listSubjectMessages(scope, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
    refetchInterval: 5_000,
    gcTime: 0,
  })
  const send = useMutation({
    mutationFn: () => window.api.addSubjectMessage(scope, { id: draftId, text: text.trim() }),
    onSuccess: () => {
      setText('')
      setDraftId(crypto.randomUUID())
      void client.invalidateQueries({ queryKey, exact: true })
    },
    onError: (error) =>
      toast.apiError(t('Could not send the message'), error, {
        fallback: t('Check your connection and try again.'),
      }),
  })

  if (read.isPending) return <p role="status">{t('Loading…')}</p>
  if (read.isError) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p className="text-secondary">{t('Could not load topics')}</p>
        <Button variant="ghost" onClick={() => void read.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  }
  const posts = read.data.pages.flatMap((page) => page.messages).toReversed()

  return (
    <>
      {read.hasNextPage && (
        <Button
          variant="ghost"
          disabled={read.isFetching}
          onClick={() => void read.fetchNextPage()}
        >
          {t('Load older messages')}
        </Button>
      )}
      {posts.length === 0 && <p className="text-tertiary">{t('No messages yet')}</p>}
      <ol className="flex flex-col gap-3">
        {posts.map((post) => (
          <li key={post.id} className="min-w-0 rounded-lg bg-state-hover px-3 py-2">
            <p className="text-xs font-medium text-secondary">
              <bdi>{post.name || t('Team member')}</bdi>
            </p>
            <p dir="auto" className="whitespace-pre-wrap break-words text-primary">
              {post.text}
            </p>
          </li>
        ))}
      </ol>
      {canWrite && (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (text.trim() && !send.isPending) send.mutate()
          }}
        >
          <label className="flex min-w-0 grow flex-col gap-1 text-secondary">
            {t('Message')}
            <textarea
              dir="auto"
              className={fieldClass}
              rows={2}
              maxLength={4000}
              disabled={send.isPending}
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setDraftId(crypto.randomUUID())
              }}
            />
          </label>
          <Button type="submit" disabled={!text.trim() || send.isPending}>
            {t('Send')}
          </Button>
        </form>
      )}
    </>
  )
}
