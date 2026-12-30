// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, shell } from 'electron'

import { removalFolderName } from '../../../shared/mexerica/workspace-set-removal.ts'
import { showAppChoice } from '../../app-dialog.ts'
import { owner } from '../local-ipc-owner.ts'
import { t } from '../i18n.ts'
import { confirm } from '../project-workspace-ipc.ts'
import type { ipcContext } from '../project-workspace-ipc.ts'

import type { WorktreeRecord, WorktreeStatus } from '../../project-workspaces/registry.ts'

type RemovalMember = { record: WorktreeRecord; status: WorktreeStatus }

type Context = Awaited<ReturnType<typeof ipcContext>>

export function removalHasLocalFiles({ status }: RemovalMember) {
  return !status.missing && (status.dirty || status.ignored > 0)
}

export async function confirmWorktreeRemoval(
  { account, event, guard, store }: Context,
  title: string,
  detail: string,
  members: RemovalMember[],
  setRoot?: string,
) {
  const affected = members.filter(removalHasLocalFiles)

  if (!affected.length) return confirm(event, title, detail, t('Confirm'))
  const parent = BrowserWindow.fromWebContents(owner(event))

  if (!parent) return false

  const choice = await showAppChoice(
    parent,
    {
      title,
      message: title,
      detail,
      review: {
        filesLabel: t('Local files in these folders will be deleted.'),
        files: affected.map(({ record }) => ({ name: removalFolderName(record) })),
      },
      alternateLabel: t('Open folder'),
      confirmLabel: t('Confirm'),
    },
    account.signal,
  )

  if (choice !== 'alternate') return choice

  for (const { record } of affected) await store.checked(store.get(record.id))
  const root = affected.length > 1 ? setRoot : affected[0].record.worktreeRoot

  guard()
  if (root && (await shell.openPath(root))) throw new Error('Could not open folder')

  return false
}
