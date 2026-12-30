// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useRef, useState } from 'react'

import {
  addCitation,
  removeCitation,
  updateCitationComment,
  useDraftCitations,
} from '../citations/citationStore.ts'

import {
  canResumeDiffComment,
  isSameCommentTarget,
  NO_DIFF_COMMENT_DRAFTS,
} from './diffCommentDrafts.ts'
import {
  applyLineClick,
  buildDiffExcerpt,
  diffCitationCovers,
  findDiffCitation,
  selectionBounds,
  selectionContains,
  selectionFromRange,
} from './diffSelection.ts'

import type { ChangedFileView } from '../project-workspaces/contract.ts'
import type {
  DiffCommentDraft,
  DiffCommentTarget,
  UpdateDiffCommentDraft,
} from './diffCommentDrafts.ts'
import type { DiffLineTarget, DiffRowEntry, DiffSelectionState } from './diffSelection.ts'
import type { TurnChangesLayout } from './preference.ts'

export function useDiffCommentEditor({
  file,
  base = '',
  layout,
  entries,
  draftKey,
  drafts = NO_DIFF_COMMENT_DRAFTS,
  updateDraft,
}: {
  file: ChangedFileView
  base?: string
  layout: TurnChangesLayout
  entries: readonly DiffRowEntry[]
  draftKey?: string
  drafts?: readonly DiffCommentDraft[]
  updateDraft?: UpdateDiffCommentDraft
}) {
  const citations = useDraftCitations(draftKey)
  const diffCitations = useMemo(
    () =>
      citations.filter(
        (citation) => citation.source.kind === 'diff' && citation.source.filePath === file.path,
      ),
    [citations, file.path],
  )
  const [editor, setEditor] = useState<DiffCommentTarget | undefined>(() =>
    drafts.findLast((draft) => canResumeDiffComment(draft, base, file, layout)),
  )
  const [focusOnOpen, setFocusOnOpen] = useState(false)
  const rowElements = useRef(new Map<string, HTMLDivElement>())
  const returnFocusKey = useRef<string | undefined>(undefined)
  const target = editor && canResumeDiffComment(editor, base, file, layout) ? editor : undefined
  const selection = target?.selection ?? null
  const editingCitation = diffCitations.find((citation) => citation.id === target?.editingId)
  const saved = target && drafts.find((draft) => isSameCommentTarget(target, draft))
  const initialComment = editingCitation?.comment ?? ''
  const comment = saved?.text ?? initialComment

  function closeComment() {
    const key =
      returnFocusKey.current ??
      (selection ? `${selection.side}:${String(selection.focus)}` : undefined)

    if (target) updateDraft?.(target)
    setEditor(undefined)
    if (key) rowElements.current.get(key)?.focus()
  }

  function submitComment() {
    if (!draftKey || !target) return
    const bounds = selectionBounds(target.selection)
    const cleaned = comment.trim() || undefined

    if (editingCitation) {
      updateCitationComment(draftKey, editingCitation.id, cleaned)
    } else {
      const excerpt = buildDiffExcerpt(entries, target.selection)

      if (!excerpt) return
      addCitation(draftKey, {
        source: { kind: 'diff', filePath: file.path, ...bounds, side: target.selection.side },
        excerpt,
        comment: cleaned,
      })
    }
    closeComment()
  }

  function removeEditing() {
    if (!draftKey || !editingCitation) return
    removeCitation(draftKey, editingCitation.id)
    closeComment()
  }

  function selectLine(line: DiffLineTarget, shiftKey: boolean) {
    if (!draftKey || !file.patch) return
    returnFocusKey.current = `${line.side}:${String(line.line)}`
    setFocusOnOpen(true)
    const patch = file.patch
    const snapshot = { base, path: file.path, previousPath: file.previousPath, patch }

    function newTarget(selection: DiffSelectionState, editingId?: string): DiffCommentTarget {
      // Stacked draws context only on the new side. Do not save a narrower old-side excerpt.
      const needsSideBySide =
        selection.side === 'old' &&
        entries.some(
          ({ row }) =>
            row.kind === 'context' &&
            row.oldLine !== null &&
            selectionContains(selection, { side: 'old', line: row.oldLine }),
        )

      return { ...snapshot, selection, editingId, needsSideBySide }
    }

    if (shiftKey && target && selection?.side === line.side) {
      const next = newTarget(applyLineClick(selection, line, true))

      if (saved && !target.editingId && !drafts.some((draft) => isSameCommentTarget(draft, next))) {
        updateDraft?.(target)
        updateDraft?.(next, saved.text)
      }
      setEditor(next)

      return
    }
    const citation = findDiffCitation(diffCitations, file.path, line)

    if (citation?.source.kind === 'diff') {
      setEditor(
        newTarget(
          selectionFromRange(line.side, citation.source.startLine, citation.source.endLine),
          citation.id,
        ),
      )

      return
    }
    const previous = drafts.findLast(
      (draft) =>
        !draft.editingId &&
        canResumeDiffComment(draft, base, file, layout) &&
        draft.selection.side === line.side &&
        draft.selection.focus === line.line,
    )

    setEditor(previous ?? newTarget(applyLineClick(selection, line, false)))
  }

  function changeComment(text: string) {
    if (target) updateDraft?.(target, text === initialComment ? undefined : text)
  }

  return {
    selection,
    focusOnOpen,
    comment,
    editingId: editingCitation?.id,
    closeComment,
    submitComment,
    removeEditing,
    selectLine,
    changeComment,
    hasComment(line: DiffLineTarget) {
      return diffCitations.some((citation) => diffCitationCovers(citation, file.path, line))
    },
    rememberRow(key: string, element: HTMLDivElement | null) {
      if (!key) return
      if (element) rowElements.current.set(key, element)
      else rowElements.current.delete(key)
    },
  }
}
