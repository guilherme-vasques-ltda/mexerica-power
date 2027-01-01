// Answering a suggestion on a person's part: keep the new text or leave the part as it was.
import { useMutation } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { answerWikiSuggestion } from './client'
import { isConflictError } from './errors'
import { wikiKeys } from './queries'

import type { WikiAnswer, WikiBlock } from '../../../../shared/mexerica/project-wiki.ts'

type AnswerInput = {
  block: WikiBlock
  expectedRevision: number
  suggestion: 'accept' | 'dismiss'
}

export function useWikiSuggestions({
  teamId,
  userId,
  projectId,
}: {
  teamId: string
  userId: string
  projectId: string
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [savingId, setSavingId] = useState<string>()
  const mutation = useMutation(
    {
      mutationFn: (input: AnswerInput) =>
        answerWikiSuggestion(
          teamId,
          projectId,
          input.block,
          input.expectedRevision,
          input.suggestion,
        ),
      onSuccess: (answer, input) => {
        queryClient.setQueryData<WikiAnswer>(wikiKeys.doc(teamId, userId, projectId), (current) =>
          current
            ? {
                ...current,
                revision: answer.revision,
                blocks: current.blocks.map((block) =>
                  block.id === answer.block.id ? answer.block : block,
                ),
              }
            : current,
        )
        setOpen((current) => {
          if (!(input.block.id in current)) return current
          const next = { ...current }

          delete next[input.block.id]

          return next
        })
        setSavingId(undefined)
        toast.success(input.suggestion === 'accept' ? t('Suggestion used.') : t('Left as it was.'))
        void queryClient.invalidateQueries({
          queryKey: wikiKeys.versions(teamId, userId, projectId),
        })
      },
      onError: (error: unknown) => {
        setSavingId(undefined)
        if (isConflictError(error)) {
          toast.error(t('The Wiki changed. Try again.'))
          void queryClient.invalidateQueries({ queryKey: wikiKeys.doc(teamId, userId, projectId) })

          return
        }
        toast.apiError(t('Could not answer the suggestion'), error)
        void queryClient.invalidateQueries({ queryKey: wikiKeys.doc(teamId, userId, projectId) })
      },
    },
    queryClient,
  )
  const toggle = useCallback(
    (block: WikiBlock) => setOpen((current) => ({ ...current, [block.id]: !current[block.id] })),
    [],
  )
  const mutate = mutation.mutate
  const answer = useCallback(
    (block: WikiBlock, suggestion: 'accept' | 'dismiss') => {
      const current = queryClient.getQueryData<WikiAnswer>(wikiKeys.doc(teamId, userId, projectId))

      if (!current?.canEdit) return
      setSavingId(block.id)
      mutate({ block, expectedRevision: current.revision, suggestion })
    },
    [mutate, projectId, teamId, userId],
  )
  const accept = useCallback((block: WikiBlock) => answer(block, 'accept'), [answer])
  const dismiss = useCallback((block: WikiBlock) => answer(block, 'dismiss'), [answer])

  return { open, savingId, toggle, accept, dismiss }
}
