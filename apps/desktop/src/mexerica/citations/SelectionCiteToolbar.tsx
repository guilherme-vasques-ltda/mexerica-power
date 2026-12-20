// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Inspired by pingdotgg/t3code FileSelectionToolbar (MIT License).
import { MessageSquarePlus, Quote, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '../../components/ui/button.tsx'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group.tsx'
import { t } from '../../i18n/index.ts'

import { addCitation } from './citationStore.ts'
import { computeToolbarPosition, resolveViewerSelection } from './selectionLines.ts'

import type { ResolvedViewerSelection, ViewerCitationTarget } from './selectionLines.ts'
import type { RefObject } from 'react'

type SelectionCiteToolbarProps = {
  rootRef: RefObject<HTMLElement | null>
  draftKey: string | undefined
  target: ViewerCitationTarget
  active?: boolean
}

const DEFAULT_TOOLBAR_SIZE = { width: 220, height: 36 }

export function SelectionCiteToolbar({
  rootRef,
  draftKey,
  target,
  active = true,
}: SelectionCiteToolbarProps) {
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const commentInputRef = useRef<HTMLInputElement | null>(null)
  const [resolved, setResolved] = useState<ResolvedViewerSelection | null>(null)
  const [commentOpen, setCommentOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  const targetKind = target.kind
  const targetFilePath = target.kind === 'plan' ? '' : target.filePath
  const targetSourceText = target.kind === 'plan' ? undefined : target.sourceText
  const targetSide = target.kind === 'plan' ? undefined : target.side
  const targetLanguage = target.kind === 'plan' ? undefined : target.language
  const targetMode = target.kind === 'plan' ? undefined : target.mode
  const targetPlanTitle = target.kind === 'plan' ? target.planTitle : ''

  const dismiss = useCallback(() => {
    setResolved(null)
    setCommentOpen(false)
    setComment('')
    setPosition(null)
  }, [])

  const readSelection = useCallback(() => {
    if (!active || !draftKey) {
      dismiss()

      return
    }
    const sel = typeof window !== 'undefined' ? window.getSelection() : null
    const nextTarget: ViewerCitationTarget =
      targetKind === 'plan'
        ? { kind: 'plan', planTitle: targetPlanTitle }
        : {
            kind: targetKind,
            filePath: targetFilePath,
            sourceText: targetSourceText,
            side: targetSide,
            language: targetLanguage,
            mode: targetMode,
          }
    const next = resolveViewerSelection(rootRef.current, sel, nextTarget)

    if (!next) {
      // Keep the toolbar alive while the user is typing a comment in its own input.
      if (commentOpen && toolbarRef.current?.contains(document.activeElement)) return
      dismiss()

      return
    }
    setResolved(next)
  }, [
    active,
    commentOpen,
    dismiss,
    draftKey,
    rootRef,
    targetFilePath,
    targetKind,
    targetLanguage,
    targetMode,
    targetPlanTitle,
    targetSide,
    targetSourceText,
  ])

  useEffect(() => {
    if (!active || !draftKey) return
    const onSelectionChange = () => readSelection()
    const onMouseUp = () => requestAnimationFrame(readSelection)
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.isComposing) return
      if (e.shiftKey || e.key.startsWith('Arrow')) readSelection()
    }
    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node | null

      if (toolbarRef.current && targetNode && toolbarRef.current.contains(targetNode)) return
      dismiss()
    }
    const onScroll = (e: Event) => {
      const targetNode = e.target as Node | null

      if (toolbarRef.current && targetNode && toolbarRef.current.contains(targetNode)) return
      dismiss()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return
      if (e.key === 'Escape' && resolved) {
        e.stopPropagation()
        dismiss()
      }
    }

    document.addEventListener('selectionchange', onSelectionChange)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, true)

    return () => {
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [active, dismiss, draftKey, readSelection, resolved])

  useLayoutEffect(() => {
    if (!resolved) return
    const el = toolbarRef.current
    const size = el
      ? {
          width: el.offsetWidth || DEFAULT_TOOLBAR_SIZE.width,
          height: el.offsetHeight || DEFAULT_TOOLBAR_SIZE.height,
        }
      : DEFAULT_TOOLBAR_SIZE
    const viewport = {
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? window.innerHeight : 720,
    }
    const next = computeToolbarPosition(resolved.rect, size, viewport)

    setPosition({ left: next.left, top: next.top })
  }, [commentOpen, resolved])

  useEffect(() => {
    if (commentOpen) commentInputRef.current?.focus()
  }, [commentOpen])

  const commit = useCallback(() => {
    if (!draftKey || !resolved) return
    const added = addCitation(draftKey, {
      source: resolved.source,
      excerpt: resolved.excerpt,
      comment: comment.trim() || undefined,
    })

    if (added) {
      window.getSelection()?.removeAllRanges()
      dismiss()
    }
  }, [comment, dismiss, draftKey, resolved])

  if (!active || !draftKey || !resolved || typeof document === 'undefined') return null

  const fallbackPos = computeToolbarPosition(resolved.rect, DEFAULT_TOOLBAR_SIZE, {
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  })
  const stylePos = position ?? { left: fallbackPos.left, top: fallbackPos.top }

  return createPortal(
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={t('Cite selection')}
      data-citation-ignore=""
      data-quote-ignore=""
      style={{ left: stylePos.left, top: stylePos.top }}
      className="fixed z-floating flex flex-col gap-1.5 rounded-lg border border-line-control surface-raised bg-composer p-1 text-main"
    >
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onMouseDown={(e) => e.preventDefault()}
          onClick={commit}
          className="text-main hover:bg-state-hover focus-visible:ring-line-focus"
        >
          <Quote className="h-3.5 w-3.5 shrink-0" />
          <span>{t('Cite in composer')}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('Add comment')}
          title={t('Add comment')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setCommentOpen((prev) => !prev)}
          className="text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-line-focus"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
        </Button>
      </div>
      {commentOpen && (
        <div className="flex items-center gap-1 border-t border-line-control/70 pt-1">
          <InputGroup className="flex h-7 w-52 items-center rounded-md border border-line-control bg-surface-sunken px-2">
            <InputGroupInput
              ref={commentInputRef}
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commit()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  dismiss()
                }
              }}
              placeholder={t('Optional comment…')}
              aria-label={t('Optional comment…')}
              className="text-[12px] text-main placeholder:text-tertiary"
            />
          </InputGroup>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Cancel')}
            title={t('Cancel')}
            onClick={dismiss}
            className="text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-line-focus"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>,
    document.body,
  )
}
