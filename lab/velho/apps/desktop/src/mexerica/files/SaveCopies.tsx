import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { folderLabel } from './labels'
import { useSaveCopy } from './use-bot-files'

type CopyFolder = 'backups' | 'conversas'

/** A copy of the Bot, or of its conversations, saved into its own folders, then shown there. */
export function SaveCopies({
  teamId,
  bot,
  onOpen,
}: {
  teamId: string
  bot: string
  onOpen: (folder: CopyFolder) => void
}) {
  const save = useSaveCopy(teamId, bot)
  const [saved, setSaved] = useState<{ name: string; folder: CopyFolder; left: number } | null>(
    null,
  )
  const run = (kind: 'backup' | 'exportConversations') =>
    save.mutate(kind, {
      onSuccess: (copy) => {
        if (!copy) return
        const folder = kind === 'backup' ? 'backups' : 'conversas'

        setSaved({ name: copy.file.name, folder, left: copy.left })
        onOpen(folder)
      },
    })

  return (
    <div className="space-y-1.5" data-testid="save-copies">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={save.isPending}
          onClick={() => run('backup')}
        >
          {t('Back up this Bot')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={save.isPending}
          onClick={() => run('exportConversations')}
        >
          {t('Export conversations')}
        </Button>
      </div>
      {save.isPending && <p className="text-[12px] text-tertiary">{t('Saving the copy…')}</p>}
      {saved && !save.isPending && (
        <p className="text-[12px] text-secondary">
          {t('Saved “{name}” in {folder}.', {
            name: saved.name,
            folder: folderLabel(saved.folder),
          })}
          {saved.left > 0 && ` ${t('Some items did not fit and were left out.')}`}
        </p>
      )}
    </div>
  )
}
