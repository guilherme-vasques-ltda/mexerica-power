// Editing a part: the draft stays through navigation, updates and conflicts, and saves over its revision.
import { useMutation } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectBridgeError } from '../project-bridge.ts'

import { hasHiddenParts, proseOf, restoreMarkdown } from './book-text'
import { patchWikiBlock } from './client'
import { isConflictError } from './errors'
import { wikiKeys, wikiQuery } from './queries'

import type { WikiAnswer, WikiBlock } from '../../../../shared/mexerica/project-wiki.ts'
import type { BlockEdit } from './WikiBlockView'

export type WikiEditState = {
  draft: string
  original: string
  baseRevision: number
  error?: string
  refreshing?: boolean
}

type SaveInput = { blockId: string; expectedRevision: number; text: string }

const conflictText = () =>
  t('The Wiki changed. Your text was kept. Save again to put it on the new version.')

export function useWikiEditing({
  teamId,
  userId,
  projectId,
  revision,
}: {
  teamId: string
  userId: string
  projectId: string
  revision: number
}) {
  const [edits, setEdits] = useState<Record<string, WikiEditState>>({})
  const [savingId, setSavingId] = useState<string>()
  const patch = useMutation(
    {
      mutationFn: (input: SaveInput) =>
        patchWikiBlock(teamId, projectId, input.blockId, input.expectedRevision, input.text),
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
        setEdits((current) => {
          if (!(input.blockId in current)) return current
          const next = { ...current }

          delete next[input.blockId]

          return next
        })
        toast.success(t('Saved.'))
        void queryClient.invalidateQueries({
          queryKey: wikiKeys.versions(teamId, userId, projectId),
        })
      },
      onError: (error: unknown, input) => {
        if (isConflictError(error)) {
          setEdits((current) => {
            const edit = current[input.blockId]

            if (!edit) return current

            return {
              ...current,
              [input.blockId]: { ...edit, error: conflictText(), refreshing: true },
            }
          })
          void queryClient
            .fetchQuery({
              ...wikiQuery(teamId, userId, projectId),
              retry: false,
              staleTime: 0,
            })
            .then((fresh) => {
              queryClient.setQueryData(wikiKeys.doc(teamId, userId, projectId), fresh)
              setEdits((current) => {
                const edit = current[input.blockId]

                if (!edit) return current

                return {
                  ...current,
                  [input.blockId]: { ...edit, baseRevision: fresh.revision, refreshing: false },
                }
              })
            })
            .catch(() => {
              setEdits((current) => {
                const edit = current[input.blockId]

                if (!edit) return current

                return { ...current, [input.blockId]: { ...edit, refreshing: false } }
              })
              void queryClient.invalidateQueries({
                queryKey: wikiKeys.doc(teamId, userId, projectId),
              })
            })

          return
        }
        const gone = error instanceof ProjectBridgeError && error.status === 404

        setEdits((current) => {
          const edit = current[input.blockId]

          if (!edit) return current

          return {
            ...current,
            [input.blockId]: {
              ...edit,
              error: gone
                ? t('This part is no longer in the Wiki. Your text was kept here.')
                : t('Could not save it. What you typed is still here.'),
            },
          }
        })
      },
      onSettled: (_answer, _error, input) => {
        setSavingId((current) => (current === input.blockId ? undefined : current))
      },
    },
    queryClient,
  )
  const startEdit = useCallback(
    (block: WikiBlock) => {
      setEdits((current) =>
        current[block.id]
          ? current
          : {
              ...current,
              [block.id]: {
                draft: proseOf(block.text),
                original: block.text,
                baseRevision: revision,
              },
            },
      )
    },
    [revision],
  )
  const changeEdit = useCallback((blockId: string, draft: string) => {
    setEdits((current) => {
      const edit = current[blockId]

      if (!edit) return current

      return { ...current, [blockId]: { ...edit, draft } }
    })
  }, [])
  const cancelEdit = useCallback((blockId: string) => {
    setEdits((current) => {
      if (!(blockId in current)) return current
      const next = { ...current }

      delete next[blockId]

      return next
    })
  }, [])
  const saveEdit = useCallback(
    (blockId: string) => {
      const edit = edits[blockId]

      if (!edit || edit.refreshing || !edit.draft.trim()) return
      setSavingId(blockId)
      patch.mutate({
        blockId,
        expectedRevision: edit.baseRevision,
        text: restoreMarkdown(edit.draft, edit.original),
      })
    },
    [edits, patch],
  )
  const editFor = useCallback(
    (block: WikiBlock): BlockEdit | undefined => {
      const edit = edits[block.id]

      if (!edit) return undefined

      return {
        draft: edit.draft,
        saving: savingId === block.id || edit.refreshing,
        error: edit.error,
        hiddenParts: hasHiddenParts(edit.original),
        onChange: (text) => changeEdit(block.id, text),
        onSave: () => saveEdit(block.id),
        onCancel: () => cancelEdit(block.id),
      }
    },
    [cancelEdit, changeEdit, edits, saveEdit, savingId],
  )

  return { edits, editFor, startEdit, changeEdit, cancelEdit, saveEdit }
}
