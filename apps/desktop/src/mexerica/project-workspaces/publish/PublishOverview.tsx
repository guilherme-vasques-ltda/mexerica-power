// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { locale, t } from '../../../i18n/index.ts'

import { workspaceRequest } from '../projectWorkspaceClient.ts'

import type { WorktreePublishOverview } from '../../../../shared/mexerica/worktree-publish-overview.ts'

export function PublishOverview({ teamId, id }: { teamId: string; id: string }) {
  const [overview, setOverview] = useState<WorktreePublishOverview>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  async function check() {
    setLoading(true)
    setFailed(false)
    setOverview(undefined)
    try {
      setOverview(await workspaceRequest('project-workspaces:publish-overview', teamId, { id }))
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const counts =
    overview &&
    ([
      [t('Saved versions'), overview.savedCount],
      [t('Files selected in Git'), overview.selectedCount],
      [t('Local edits outside the selection'), overview.draftCount],
    ] as const)

  return (
    <section className="space-y-2" aria-label={t('Review changes')}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="xs"
          onClick={() => void check()}
          disabled={loading}
        >
          {failed ? t('Try again') : t('Review changes')}
        </Button>
        <span role="status" className="text-secondary">
          {loading ? t('Loading…') : failed ? t('Could not read the selection.') : ''}
        </span>
      </div>
      {counts && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg bg-surface-raised px-3 py-2">
          {counts.map(([label, count]) => (
            <div className="contents" key={label}>
              <dt className="text-secondary">{label}</dt>
              <dd className="text-end tabular-nums">{count?.toLocaleString(locale) ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {overview && overview.selectedFiles.length > 0 && (
        <ul
          className="max-h-28 overflow-y-auto text-tertiary"
          aria-label={t('Files selected in Git')}
        >
          {overview.selectedFiles.map((file) => (
            <li key={file} dir="auto" className="break-all font-mono">
              {file}
            </li>
          ))}
          {overview.selectedCount > overview.selectedFiles.length && (
            <li>
              {t('+{count} more', {
                count: overview.selectedCount - overview.selectedFiles.length,
              })}
            </li>
          )}
        </ul>
      )}
      <p className="text-secondary">
        {t(
          'This check is for reference. Save and send still includes all current changes in the copy.',
        )}
      </p>
    </section>
  )
}
