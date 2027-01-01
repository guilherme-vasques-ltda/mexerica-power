// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { fieldClass } from '../../components/ui/input-group.tsx'
import { t } from '../../i18n/index.ts'
import { CITATION_MAX_COMMENT_CHARS } from '../citations/citationModel.ts'

import type { KeyboardEvent } from 'react'

export function DiffCommentBox({
  comment,
  focusOnOpen,
  onChange,
  editing = false,
  onSubmit,
  onCancel,
  onRemove,
}: {
  comment: string
  focusOnOpen: boolean
  onChange: (comment: string) => void
  editing?: boolean
  onSubmit: () => void
  onCancel: () => void
  onRemove?: () => void
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (focusOnOpen) textareaRef.current?.focus()
  }, [focusOnOpen])

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()

      return
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      onSubmit()
    }
  }

  return (
    <div
      data-diff-comment-box=""
      className="flex flex-col gap-2 rounded-lg border border-line-control bg-surface-raised p-2 text-[12px] text-main"
    >
      <textarea
        ref={textareaRef}
        value={comment}
        maxLength={CITATION_MAX_COMMENT_CHARS}
        rows={3}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t('Optional comment…')}
        aria-label={t('Comment')}
        className={`${fieldClass} resize-y py-1.5`}
      />
      <div className="flex items-center justify-between gap-2">
        <div>
          {editing && onRemove && (
            <Button type="button" variant="ghost" size="xs" onClick={onRemove}>
              {t('Remove')}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button type="button" variant="primary" size="xs" onClick={onSubmit}>
            {editing ? t('Save') : t('Add comment')}
          </Button>
        </div>
      </div>
    </div>
  )
}
