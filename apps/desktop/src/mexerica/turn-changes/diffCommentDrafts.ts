// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useState } from 'react'

import { selectionBounds } from './diffSelection.ts'

import type { ChangedFileView } from '../project-workspaces/contract.ts'
import type { DiffSelectionState } from './diffSelection.ts'
import type { TurnChangesLayout } from './preference.ts'

export type DiffCommentTarget = {
  base: string
  path: string
  previousPath?: string
  patch: string
  selection: DiffSelectionState
  editingId?: string
  needsSideBySide: boolean
}

export type DiffCommentDraft = DiffCommentTarget & { text: string }

export const NO_DIFF_COMMENT_DRAFTS: readonly DiffCommentDraft[] = []

export function canResumeDiffComment(
  target: DiffCommentTarget,
  base: string,
  file: ChangedFileView,
  layout: TurnChangesLayout,
): boolean {
  return (
    target.base === base &&
    target.path === file.path &&
    target.previousPath === file.previousPath &&
    target.patch === file.patch &&
    (!target.needsSideBySide || layout === 'side-by-side')
  )
}

export function isSameCommentTarget(target: DiffCommentTarget, other: DiffCommentTarget) {
  const { startLine, endLine } = selectionBounds(target.selection)
  const range = selectionBounds(other.selection)

  return (
    target.base === other.base &&
    target.path === other.path &&
    target.previousPath === other.previousPath &&
    target.patch === other.patch &&
    target.editingId === other.editingId &&
    target.selection.side === other.selection.side &&
    range.startLine === startLine &&
    range.endLine === endLine
  )
}

export type UpdateDiffCommentDraft = (target: DiffCommentTarget, text?: string) => void

export function useDiffCommentDrafts() {
  const [draftsByFile, setDraftsByFile] = useState<
    ReadonlyMap<string, readonly DiffCommentDraft[]>
  >(() => new Map())
  const updateDraft = useCallback<UpdateDiffCommentDraft>((target, text) => {
    setDraftsByFile((all) => {
      const remaining = (all.get(target.path) ?? NO_DIFF_COMMENT_DRAFTS).filter(
        (draft) => !isSameCommentTarget(draft, target),
      )
      const next = new Map(all)

      if (text !== undefined) remaining.push({ ...target, text })
      if (remaining.length > 0) next.set(target.path, remaining)
      else next.delete(target.path)

      return next
    })
  }, [])

  return { draftsByFile, updateDraft }
}
