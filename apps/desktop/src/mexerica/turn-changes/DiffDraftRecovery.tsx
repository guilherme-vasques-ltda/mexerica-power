// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

import { canResumeDiffComment } from './diffCommentDrafts.ts'

import type { TaskChanges } from '../project-workspaces/contract.ts'
import type { DiffCommentDraft, UpdateDiffCommentDraft } from './diffCommentDrafts.ts'
import type { TurnChangesLayout } from './preference.ts'

async function copyDraft(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(t('Copied'))
  } catch (error) {
    toast.apiError(t('Could not copy'), error, { fallback: t('Try again') })
  }
}

export function DiffDraftRecovery({
  ready,
  layout,
  draftsByFile,
  updateDraft,
}: {
  ready?: Extract<TaskChanges, { state: 'ready' }>
  layout: TurnChangesLayout
  draftsByFile: ReadonlyMap<string, readonly DiffCommentDraft[]>
  updateDraft: UpdateDiffCommentDraft
}) {
  if (draftsByFile.size === 0) return null
  const currentFiles = new Map(ready?.files.map((file) => [file.path, file]))
  const detached = [...draftsByFile.values()].flat().filter((draft) => {
    const file = currentFiles.get(draft.path)

    return !ready || !file || !canResumeDiffComment(draft, ready.base, file, layout)
  })

  if (detached.length === 0) return null

  return (
    <section
      aria-label={t('Drafts')}
      className="mt-3 max-h-44 shrink-0 overflow-y-auto rounded-lg bg-surface-panel p-3 text-[12px]"
    >
      <h3 className="font-medium">{t('Drafts')}</h3>
      <p className="mt-1 text-secondary">
        {t('The original lines could not be confirmed. Copy your draft to use it again.')}
      </p>
      {detached.map((draft, index) => (
        <div key={`${draft.path}:${String(index)}`} className="mt-2">
          <p className="break-all font-mono text-tertiary">{draft.path}</p>
          <p className="my-1 whitespace-pre-wrap break-words">{draft.text}</p>
          <div className="flex flex-wrap gap-1">
            <Button variant="secondary" size="xs" onClick={() => void copyDraft(draft.text)}>
              {t('Copy text')}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => updateDraft(draft)}>
              {t('Discard draft')}
            </Button>
          </div>
        </div>
      ))}
    </section>
  )
}
