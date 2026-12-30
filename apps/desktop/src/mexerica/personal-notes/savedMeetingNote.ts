// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { fieldsOf } from './actions'
import { noteQuery } from './client'

import type { NotesScope } from './contract'
import type { createSaver } from './saver'

export async function savedMeetingNote(
  scope: NotesScope,
  id: string,
  saver: ReturnType<typeof createSaver>,
  isOpen: () => boolean,
) {
  if (!isOpen() || (await saver.flush()) !== 'saved' || !isOpen()) return
  try {
    // Flush can be a no-op. Read the current revision even when we have no edits.
    const saved = await queryClient.query({
      ...noteQuery(scope, id),
      staleTime: 0,
      retry: false,
      networkMode: 'always',
    })

    if (!isOpen() || saver.status !== 'saved' || saved.rev < saver.base.rev) return
    if (saved.rev > saver.base.rev) saver.rebase({ rev: saved.rev, fields: fieldsOf(saved) }, false)

    return saved
  } catch (error) {
    if (isOpen())
      toast.apiError(t('Could not create the task'), error, {
        fallback: t('Check your connection and try again.'),
      })
  }
}
