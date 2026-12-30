// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Archive, ArchiveRestore } from 'lucide-react'

import { BulkActionBar } from '../../components/BulkActionBar'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { useSkillArchive } from './useSkillArchive'

export function SkillArchiveControls({
  archive,
  onToggle,
}: {
  archive: ReturnType<typeof useSkillArchive>
  onToggle: () => void
}) {
  if (!archive.offered) return null
  const action = archive.archived ? t('Restore Skills') : t('Archive Skills')

  return (
    <>
      <div className="flex items-center px-4 py-2">
        <Button
          type="button"
          variant={archive.archived ? 'secondary' : 'ghost'}
          size="xs"
          onClick={onToggle}
          disabled={archive.busy}
          aria-pressed={archive.archived}
        >
          <Archive size={14} aria-hidden />
          {t('Archived Skills')}
        </Button>
      </div>
      {archive.manage && (
        <BulkActionBar
          count={archive.selected.size}
          actions={[
            {
              key: 'skill-archive',
              label: action,
              icon: archive.archived ? ArchiveRestore : Archive,
              disabled: archive.busy,
              onClick: () =>
                archive.open(archive.rows.filter((row) => archive.selected.has(row.name))),
            },
          ]}
          onClear={() => archive.setSelected(new Set())}
        />
      )}
      {archive.confirmation && (
        <ConfirmDialog
          open
          title={action}
          description={
            archive.confirmation.archived
              ? t(
                  'Agents stop receiving these Skills on new runs. Files and links stay in your library.',
                )
              : t('These Skills return to the library with their files and Agent settings.')
          }
          confirmLabel={action}
          onClose={archive.close}
          onConfirm={archive.confirm}
        />
      )}
    </>
  )
}
