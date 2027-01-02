// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MAX_NOTES } from '../../../../shared/mexerica/skyberga-notes.ts'
import { sky } from '../copy.ts'

import type { NotesReply } from '../../../../shared/mexerica/skyberga-notes.ts'

/** What Settings says when a note was refused. Null when it did what was asked. */
export function problemText(reply: NotesReply | null): string | null {
  if (reply?.ok) return null
  const app = reply?.app ?? ''

  switch (reply?.problem) {
    case 'secret':
      return sky('It has a password or a code. Take that part out to save.')
    case 'protected':
      return sky('I never read or act in {app}, so it takes no note.', { app })
    case 'taken':
      return sky('There is already a note for {app}. Edit that one.', { app })
    case 'full':
      return sky('You already have {max} notes. Delete one to save another.', { max: MAX_NOTES })
    case 'vault':
      return sky('This Mac has no safe place to keep it, so I did not save it.')
    case 'nothing':
    case undefined:
      return sky('I could not save that. Nothing changed.')
  }
}
