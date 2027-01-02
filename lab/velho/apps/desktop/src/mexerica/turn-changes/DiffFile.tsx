// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { memo } from 'react'

import { t } from '../../i18n/index.ts'
import { FileStatusIcon } from '../../views/github-repo/FileStatusIcon.tsx'
import { changedFileAnchor } from '../../views/github-repo/fileTree.ts'

import { DiffFileBody } from './DiffFileBody.tsx'
import { diffBodyHeight } from './diffModel.ts'
import { useDrawnNearScreen } from './useDrawnNearScreen.ts'

import type { ChangedFileView } from '../project-workspaces/contract.ts'
import type { DiffCommentDraft, UpdateDiffCommentDraft } from './diffCommentDrafts.ts'
import type { TurnChangesLayout } from './preference.ts'

export const DiffFile = memo(function DiffFile({
  file,
  layout,
  colorBlind,
  draftKey,
  drawAtOnce,
  base,
  drafts,
  updateDraft,
}: {
  file: ChangedFileView
  layout: TurnChangesLayout
  colorBlind: boolean
  draftKey?: string
  drawAtOnce: boolean
  base: string
  drafts: readonly DiffCommentDraft[]
  updateDraft: UpdateDiffCommentDraft
}) {
  const status = file.status === 'deleted' ? 'removed' : file.status
  const { ref, drawn } = useDrawnNearScreen(drawAtOnce || !file.patch || drafts.length > 0)

  return (
    <Collapsible.Root
      ref={ref}
      defaultOpen
      id={changedFileAnchor(file.path)}
      className="shrink-0 scroll-mt-3 overflow-hidden rounded-lg border border-line-control/80 bg-surface-sheet"
    >
      <Collapsible.Trigger className="group flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus">
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 text-tertiary transition-transform group-data-[panel-open]:rotate-90"
          strokeWidth={2}
          aria-hidden
        />
        <FileStatusIcon status={status} />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-main" title={file.path}>
          {file.path}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
          <span
            className={clsx(
              'text-[11px] font-medium',
              colorBlind ? 'text-diff-added' : 'text-success',
            )}
          >
            +{file.additions}
          </span>
          <span
            className={clsx(
              'text-[11px] font-medium',
              colorBlind ? 'text-diff-removed' : 'text-error',
            )}
          >
            −{file.deletions}
          </span>
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible border-t border-line-control/70">
        {file.previousPath && (
          <div className="border-b border-line-control/60 px-3 py-1.5 text-[11px] text-tertiary">
            {t('Renamed from')} <span className="break-all font-mono">{file.previousPath}</span>
          </div>
        )}
        {drawn ? (
          <DiffFileBody
            file={file}
            layout={layout}
            colorBlind={colorBlind}
            draftKey={draftKey}
            base={base}
            drafts={drafts}
            updateDraft={updateDraft}
          />
        ) : (
          <div style={{ height: diffBodyHeight(file.patch, layout) }} />
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  )
})
