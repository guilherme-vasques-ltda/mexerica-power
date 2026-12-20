// The line above the message box: every file the Bot changed in this conversation (MEP-1305), shown
// once more than one reply changed files, or when a reply's round has no card of its own.
import { ChevronRight, FileDiff } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { fileCount } from '../../files/labels'

import { repliesOf } from './replyKeys'
import { hasUnplaced } from './turnMatch'
import { openUndoPage } from './undoPage'
import { filesOf, turnsVersion, useTurns } from './useCheckpoints'

import type { Tab } from '../../../components/agent/panel/model'

export function ChangesLink({ tab }: { tab: Tab }) {
  const all = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const turns = all.filter((turn) => !turn.undone && filesOf(turn) > 0)
  const files = turns.reduce((total, turn) => total + filesOf(turn), 0)

  if (turns.length < 2 && !hasUnplaced(tab.messages, turns, repliesOf(tab.sessionId))) return null

  return (
    <div className="px-3 pt-2">
      <Button variant="ghost" size="xs" onClick={() => openUndoPage(tab.sessionId)}>
        <FileDiff aria-hidden className="h-3.5 w-3.5" />
        {t('Changes in this conversation')}
        <span className="text-tertiary">· {fileCount(files)}</span>
        <ChevronRight aria-hidden className="h-3.5 w-3.5" />
      </Button>
    </div>
  )
}
