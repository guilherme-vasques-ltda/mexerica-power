// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { t } from '../../../i18n/index.ts'

import type { PublishPreview } from '../../../../shared/mexerica/worktree-publish.ts'

export function PublishScopePreview({
  preview,
  includeAll,
  disabled,
  onIncludeAll,
}: {
  preview: PublishPreview
  includeAll: boolean
  disabled: boolean
  onIncludeAll: (include: boolean) => void
}) {
  const { draftCount, fileCount, files, savedCount, selection } = preview
  const leavesAllChanges = selection.scope === 'all' && !includeAll

  return (
    <div className="space-y-2">
      {preview.target && (
        <p className="text-secondary">
          GitHub:{' '}
          <code dir="ltr" className="break-all text-main">
            {preview.target}
          </code>
        </p>
      )}
      <p className="text-secondary">{t('Commits already saved: {count}', { count: savedCount })}</p>
      {selection.scope === 'all' && fileCount > 0 && (
        <label className="flex items-start gap-2 text-main">
          <Checkbox checked={includeAll} onCheckedChange={onIncludeAll} disabled={disabled} />
          <span>{t('Save all changes in this folder')}</span>
        </label>
      )}
      {selection.scope !== 'saved' && (
        <p className="text-secondary">
          {selection.scope === 'staged'
            ? t('Only the versions selected in Git will be saved.')
            : t('No changes are selected. By default, only saved commits can be sent.')}
        </p>
      )}
      <p className="text-secondary">
        {t('Files with drafts that stay here: {count}', {
          count: draftCount + (leavesAllChanges ? fileCount : 0),
        })}
      </p>
      {fileCount > 0 && (selection.scope === 'staged' || includeAll) && (
        <div>
          <p className="text-secondary">{t('Files to save: {count}', { count: fileCount })}</p>
          <ul className="max-h-28 overflow-y-auto text-tertiary">
            {files.map((file) => (
              <li className="break-all font-mono" key={file} dir="auto">
                {file}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
