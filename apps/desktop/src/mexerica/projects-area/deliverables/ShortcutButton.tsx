import { FolderSymlink } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { useDriveEnabled } from '../../drive/useDriveEnabled'

import { useShortcuts } from './shortcuts'

/** Adds the deliverable to the person's own Drive as a shortcut, or takes it out (MEP-2645). */
export function ShortcutButton({
  teamId,
  projectId,
  deliverableId,
}: {
  teamId: string
  projectId: string
  deliverableId: string
}) {
  const { enabled, list, items, add, remove, busy } = useShortcuts(teamId)

  const drive = useDriveEnabled()

  if (!enabled || !drive || !list.isSuccess) return null
  const mine = items.find(
    ({ target }) => target?.item.id === deliverableId && target.item.projectId === projectId,
  )

  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={busy}
      onClick={() => (mine ? remove.mutate(mine.id) : add.mutate({ projectId, id: deliverableId }))}
    >
      <FolderSymlink className="size-3.5" aria-hidden />
      {mine ? t('Remove shortcut') : t('Add shortcut to Drive')}
    </Button>
  )
}
