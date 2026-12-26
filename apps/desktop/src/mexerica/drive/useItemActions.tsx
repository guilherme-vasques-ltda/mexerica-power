import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { changeDrive, readDocument } from './client'
import { duplicateItem, TooManyFiles } from './duplicate'
import { exportName } from './EditorDraft'
import { toastFailed } from './failedToast'
import { ItemDialogs } from './ItemDialogs'
import { ItemMenu } from './ItemMenu'
import { itemErrorOf, itemName } from './items'
import { driveLinkFilter } from './links'
import { canHoldFolders } from './library'
import { useDriveCopy, useDriveFolders } from './useDriveEnabled'

import type { StoredFile } from '../files/contract'
import type { DriveEntry } from './contract'
import type { ItemDialog } from './ItemDialogs'
import type { DriveItem } from './items'
import type { Location } from './library'

type Options = {
  teamId: string
  userId: string
  location: Location
  folders: string[]
  locked: (name: string) => boolean
  fileLinks: boolean
  /** The person may change the files and folders of the open place. */
  canWrite: boolean
  onFolder: (name: string) => void
  onOpen: (id: string) => void
  onShare: (id: string) => void
  onDownload?: (file: StoredFile) => void
}

/** The menus of the rows and the dialogs they open (MEP-1805). */
export function useItemActions({
  teamId,
  userId,
  location,
  folders,
  locked,
  fileLinks,
  canWrite,
  onFolder,
  onOpen,
  onShare,
  onDownload,
}: Options) {
  const { target, folder } = location
  const [dialog, setDialog] = useState<ItemDialog>()
  const serverFolders = useDriveFolders()
  const copies = useDriveCopy() && canWrite
  const changesFolders = serverFolders && canWrite && canHoldFolders(location)

  function refresh() {
    for (const list of [
      'files',
      'file-link',
      'list',
      'browser-files',
      'browser-documents',
      'public-links',
    ])
      void queryClient.invalidateQueries({
        queryKey: [...queryKeys.team(teamId), 'drive', userId, list],
      })
  }
  const duplicating = useMutation(
    {
      // One at a time: each looks for a free name beside its original.
      scope: { id: 'drive-duplicate' },
      mutationFn: (item: DriveItem) => duplicateItem(teamId, userId, item),
      onSuccess: (failed, item) => {
        if (failed.length) toastFailed(failed)
        else toast.success(t('Done'), itemName(item))
      },
      onError: (error) =>
        toast.apiError(t('Could not duplicate'), error, {
          fallback:
            error instanceof TooManyFiles
              ? t('A folder with 1,000 files or more cannot be duplicated.')
              : itemErrorOf(error),
        }),
      onSettled: refresh,
    },
    queryClient,
  )
  const duplicate = (item: DriveItem) => () => duplicating.mutate(item)
  const ask = (action: 'rename' | 'move' | 'remove', item: DriveItem) => () =>
    setDialog({ action, item })

  function restore(file: StoredFile) {
    if (!target) return
    changeDrive(teamId, { kind: 'restoreFile', target, id: file.id })
      .then(() => toast.success(t('File restored')))
      .catch((error: unknown) =>
        toast.error(t('Could not restore the file'), itemErrorOf(error) ?? t('Try again.')),
      )
      .finally(refresh)
  }

  async function exportDocument({ id }: DriveEntry) {
    try {
      const { title, content } = await readDocument(teamId, id)

      await api.saveTextFile(exportName(title), content)
    } catch (error) {
      toast.error(t('Could not export Markdown'), itemErrorOf(error))
    }
  }

  return {
    refresh,
    duplicating: duplicating.isPending,
    onNewFolder:
      changesFolders && target ? () => setDialog({ action: 'create', target, folder }) : undefined,
    rows: {
      folderActions(name: string) {
        if (!target || location.category !== 'active') return null
        const edit = changesFolders && !locked(name)
        const path = folder ? `${folder}/${name}` : name
        const item: DriveItem = { type: 'folder', target, path }

        return (
          <ItemMenu
            teamId={teamId}
            userId={userId}
            item={item}
            canPublicLink={canWrite && target.scope !== 'bot'}
            filter={driveLinkFilter(item, userId, fileLinks)}
            onOpen={() => onFolder(name)}
            onRename={edit ? ask('rename', item) : undefined}
            onMove={edit ? ask('move', item) : undefined}
            onDuplicate={
              copies && changesFolders && target.scope !== 'bot' ? duplicate(item) : undefined
            }
            onRemove={edit ? ask('remove', item) : undefined}
          />
        )
      },
      documentActions(doc: DriveEntry) {
        const { scope, ref } = doc
        const item: DriveItem = {
          type: 'document',
          target: scope === 'bot' || scope === 'group' ? { scope, ref } : { scope },
          doc,
        }
        // A document someone shared sits in its owner's folders, which are not this person's.
        const own = scope !== 'personal' || doc.ownerId === userId

        return (
          <ItemMenu
            teamId={teamId}
            userId={userId}
            item={item}
            canPublicLink={doc.canManage && own && !doc.archived && scope !== 'bot'}
            filter={driveLinkFilter(item, userId, fileLinks)}
            onOpen={() => onOpen(doc.id)}
            onDownload={() => void exportDocument(doc)}
            onRename={doc.canEdit ? ask('rename', item) : undefined}
            onMove={doc.canEdit && own ? ask('move', item) : undefined}
            onDuplicate={doc.canEdit && own && !doc.archived ? duplicate(item) : undefined}
            onShare={
              doc.canManage && scope === 'personal' && !doc.archived
                ? () => onShare(doc.id)
                : undefined
            }
            onRemove={doc.canManage && !doc.archived ? ask('remove', item) : undefined}
          />
        )
      },
      fileActions(file: StoredFile) {
        if (!target || (!canWrite && location.category === 'trash')) return null
        const edit = canWrite

        if (location.category === 'trash')
          return (
            <Button size="xs" variant="secondary" onClick={() => restore(file)}>
              {t('Restore')}
            </Button>
          )
        const item: DriveItem = { type: 'file', target, file }

        return (
          <ItemMenu
            teamId={teamId}
            userId={userId}
            item={item}
            canPublicLink={canWrite && target.scope !== 'bot'}
            filter={file.state === 'ready' ? driveLinkFilter(item, userId, fileLinks) : undefined}
            onDownload={onDownload && file.state === 'ready' ? () => onDownload(file) : undefined}
            onRename={edit ? ask('rename', item) : undefined}
            onMove={edit ? ask('move', item) : undefined}
            onDuplicate={copies && file.state === 'ready' ? duplicate(item) : undefined}
            onRemove={edit ? ask('remove', item) : undefined}
          />
        )
      },
    },
    dialogs: dialog && (
      <ItemDialogs
        teamId={teamId}
        userId={userId}
        dialog={dialog}
        siblings={folders}
        onDone={() => {
          setDialog(undefined)
          refresh()
        }}
        onClose={() => setDialog(undefined)}
      />
    ),
  }
}
