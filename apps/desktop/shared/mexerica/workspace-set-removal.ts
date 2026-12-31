// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type WorkspaceSetRemoval = boolean | { removedFolders: string[]; stoppedAt: string }

export function removalFolderName(record: {
  setId?: string
  sourceRoot: string
  worktreeRoot: string
}): string {
  const folder = record.setId ? record.worktreeRoot : record.sourceRoot

  return folder.split(/[\\/]/).findLast(Boolean) ?? folder
}
