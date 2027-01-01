// One part of a page: its heading, who wrote it, a suggestion and its Markdown.
import { Link2, Pencil } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { WikiMarkdown } from './WikiMarkdown'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

export type BlockEdit = {
  draft: string
  saving?: boolean
  error?: string
  hiddenParts: boolean
  onChange: (text: string) => void
  onSave: () => void
  onCancel: () => void
}

const actionButton =
  'opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none [&_svg]:size-3.5'

export function WikiBlockView({
  block,
  page,
  pages,
  teamId,
  projectId,
  byName,
  edit,
  suggestionOpen,
  suggestionSaving,
  onOpenPage,
  onOpenNuphosLink,
  onStartEdit,
  onCopyPart,
  onToggleSuggestion,
  onAcceptSuggestion,
  onDismissSuggestion,
}: {
  block: WikiBlock
  page: WikiPage
  pages: WikiPage[]
  teamId: string
  projectId: string
  /** undefined for the AI, empty for a deleted account. */
  byName?: string
  edit?: BlockEdit
  suggestionOpen?: boolean
  suggestionSaving?: boolean
  onOpenPage: (pageId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  onStartEdit?: (block: WikiBlock) => void
  onCopyPart?: (block: WikiBlock) => void
  onToggleSuggestion?: (block: WikiBlock) => void
  onAcceptSuggestion?: (block: WikiBlock) => void
  onDismissSuggestion?: (block: WikiBlock) => void
}) {
  const area = useId()
  const lead = !block.heading
  const suggestion =
    block.by !== 'ai' && onToggleSuggestion ? block.outdated?.suggestion : undefined

  if (edit) {
    return (
      <section className="group relative mt-8" data-wiki-block={block.id}>
        <header className="flex min-h-7 items-center gap-1">
          <h2 className="text-[18px] leading-[1.3] font-semibold tracking-[-0.01em] text-primary">
            {block.heading ?? page.title}
          </h2>
        </header>
        <label htmlFor={area} className="sr-only">
          {t('Part text')}
        </label>
        <textarea
          id={area}
          autoFocus
          value={edit.draft}
          onChange={(event) => edit.onChange(event.target.value)}
          aria-invalid={edit.error ? true : undefined}
          className="mt-2 block min-h-[150px] max-h-[50vh] w-full resize-y rounded-[10px] border border-line-control bg-surface-raised px-3 py-2 text-[15px] leading-[1.6] text-primary outline-none [field-sizing:content] focus:border-line-focus focus-visible:ring-1 focus-visible:ring-line-focus"
        />
        <p className="mt-1.5 text-[12.5px] text-secondary">
          {edit.hiddenParts && t('The drawing or table stays below the text. ')}
          {t('After saving, the update does not change this part.')}
        </p>
        {edit.error && (
          <p role="alert" className="mt-1.5 text-[12.5px] text-status-danger">
            {edit.error}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" onClick={edit.onSave} disabled={edit.saving || !edit.draft.trim()}>
            {edit.saving ? t('Saving…') : t('Save')}
          </Button>
          <Button size="sm" variant="secondary" onClick={edit.onCancel} disabled={edit.saving}>
            {t('Cancel')}
          </Button>
        </div>
      </section>
    )
  }

  const byLine =
    block.by === 'ai'
      ? undefined
      : byName
        ? t('Written by {name}. The update does not change this part.', { name: byName })
        : t('Written by a former member. The update does not change this part.')

  return (
    <section
      id={`wiki-part-${block.id}`}
      data-wiki-part={block.id}
      data-wiki-block={block.id}
      className={lead ? 'relative mt-[18px]' : 'group relative mt-8'}
    >
      {!lead && (
        <header className="flex min-h-7 items-center gap-1">
          <h2 className="text-[18px] leading-[1.3] font-semibold tracking-[-0.01em] text-primary">
            {block.heading}
          </h2>
          {onCopyPart && (
            <IconButton
              label={t('Copy address of this part')}
              size="md"
              className={actionButton}
              icon={<Link2 aria-hidden />}
              onClick={() => onCopyPart(block)}
            />
          )}
          {onStartEdit && (
            <IconButton
              label={t('Edit this part')}
              size="md"
              className={actionButton}
              icon={<Pencil aria-hidden />}
              onClick={() => onStartEdit(block)}
            />
          )}
        </header>
      )}
      {byLine && (
        <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-tertiary">
          <Pencil aria-hidden className="size-[13px] shrink-0" />
          {byLine}
        </p>
      )}
      {suggestion && (
        <div className="mt-2.5 mb-1 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-state-selected px-3 py-2.5">
          <p className="flex-1 basis-[260px] text-[13px] text-primary">
            {block.outdated?.reason ?? t('This part may be out of date.')}
          </p>
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={Boolean(suggestionOpen)}
            onClick={() => onToggleSuggestion?.(block)}
          >
            {suggestionOpen ? t('Close') : t('See suggestion')}
          </Button>
          {suggestionOpen && (
            <div className="basis-full">
              <div className="my-1 rounded-lg bg-surface-panel px-3 py-2">
                <b className="block text-[12px] font-semibold text-secondary">{t('Suggestion')}</b>
                <WikiMarkdown
                  text={suggestion}
                  pages={pages}
                  teamId={teamId}
                  projectId={projectId}
                  onOpenPage={onOpenPage}
                  onOpenNuphosLink={onOpenNuphosLink}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={suggestionSaving}
                  onClick={() => onAcceptSuggestion?.(block)}
                >
                  {t('Use suggestion')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={suggestionSaving}
                  onClick={() => onDismissSuggestion?.(block)}
                >
                  {t('Leave as is')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <WikiMarkdown
        className={lead ? undefined : 'mt-1.5'}
        text={block.text}
        pages={pages}
        teamId={teamId}
        projectId={projectId}
        onOpenPage={onOpenPage}
        onOpenNuphosLink={onOpenNuphosLink}
      />
    </section>
  )
}
