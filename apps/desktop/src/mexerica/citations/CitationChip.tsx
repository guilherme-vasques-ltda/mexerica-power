// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { FileCode2, GitCompareArrows, ListChecks, MessageSquarePlus, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group.tsx'
import { t } from '../../i18n/index.ts'

import { formatCitationLabel } from './citationModel.ts'
import { removeCitation, updateCitationComment } from './citationStore.ts'

import type { CitationItem, CitationSource } from './citationModel.ts'

function SourceIcon({ source }: { source: CitationSource }) {
  if (source.kind === 'diff') {
    return <GitCompareArrows className="h-3.5 w-3.5 shrink-0 text-tertiary" />
  }
  if (source.kind === 'plan') {
    return <ListChecks className="h-3.5 w-3.5 shrink-0 text-tertiary" />
  }

  return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-tertiary" />
}

export function CitationChip({ draftKey, item }: { draftKey?: string; item: CitationItem }) {
  const [editing, setEditing] = useState(false)
  const [draftComment, setDraftComment] = useState(item.comment ?? '')
  const label = formatCitationLabel(item.source)
  const isMono = item.source.kind !== 'plan'

  function commitComment() {
    updateCitationComment(draftKey, item.id, draftComment)
    setEditing(false)
  }

  return (
    <div
      data-citation-chip={item.id}
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-line-control bg-agentCanvas px-2.5 py-1.5 text-[12px] text-main"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <SourceIcon source={item.source} />
          <span
            className={
              isMono
                ? 'truncate font-mono text-[11px] font-medium text-main'
                : 'truncate text-[12px] font-medium text-main'
            }
            title={label}
          >
            {label}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Edit citation comment')}
            title={t('Edit citation comment')}
            onClick={() => {
              setDraftComment(item.comment ?? '')
              setEditing((prev) => !prev)
            }}
            className="text-tertiary hover:bg-state-hover hover:text-main"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Remove citation {label}', { label })}
            title={t('Remove citation')}
            onClick={() => removeCitation(draftKey, item.id)}
            className="text-tertiary hover:bg-state-hover hover:text-main"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <p className="line-clamp-2 whitespace-pre-wrap break-words text-[12px] leading-[18px] text-secondary">
        {item.excerpt}
      </p>
      {editing ? (
        <InputGroup className="flex h-6 w-full items-center rounded-md border border-line-control bg-surface-sunken px-2">
          <InputGroupInput
            type="text"
            value={draftComment}
            onChange={(e) => setDraftComment(e.target.value)}
            onBlur={commitComment}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                commitComment()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setDraftComment(item.comment ?? '')
                setEditing(false)
              }
            }}
            placeholder={t('Optional comment…')}
            aria-label={t('Optional comment…')}
            autoFocus
            className="text-[12px] text-main placeholder:text-tertiary"
          />
        </InputGroup>
      ) : (
        item.comment && (
          <p className="truncate text-[12px] text-tertiary">
            <span className="font-medium text-secondary">{t('Comment')}: </span>
            {item.comment}
          </p>
        )
      )}
    </div>
  )
}

export function CitationChipsList({
  draftKey,
  citations,
}: {
  draftKey?: string
  citations: readonly CitationItem[]
}) {
  if (citations.length === 0) return null

  return (
    <div
      role="list"
      aria-label={t('Citations')}
      className="mb-2 flex flex-col gap-1.5"
      data-citation-ignore=""
    >
      {citations.map((item) => (
        <div role="listitem" key={item.id}>
          <CitationChip draftKey={draftKey} item={item} />
        </div>
      ))}
    </div>
  )
}
