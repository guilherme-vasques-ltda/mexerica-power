// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'

import { isNotesList } from '../../../../../shared/mexerica/skyberga-notes.ts'
import { systemVault } from '../saved/desktop-vault.ts'
import { createLockedStore } from '../saved/store.ts'

/** The notes of each account, in the folder where this app keeps its data. */
export const notesStore = (folder: string) =>
  createLockedStore(join(folder, 'skyberga-notes-v1'), systemVault, isNotesList)
