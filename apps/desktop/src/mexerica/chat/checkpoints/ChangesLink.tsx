// The line above the message box: every file the Bot changed in this conversation (MEP-1305).
import { ChevronRight, FileDiff } from 'lucide-react'

import { t } from '../../../i18n'

import { filesText } from './skipCopy'
import { openUndoPage } from './undoPage'
import { filesOf, turnsVersion, useTurns } from './useCheckpoints'

import type { Tab } from '../../../components/agent/panel/model'

export function ChangesLink({ tab }: { tab: Tab }) {
  const turns = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const files = turns
    .filter((turn) => !turn.undone)
    .reduce((total, turn) => total + filesOf(turn), 0)

  if (files === 0) return null

  return (
    <div className="px-3 pt-2">
      <button
        type="button"
        onClick={() => openUndoPage(tab.sessionId)}
        className="flex items-center gap-1.5 rounded px-1 py-0.5 text-[12px] text-secondary hover:bg-state-hover hover:text-main"
      >
        <FileDiff aria-hidden className="h-3.5 w-3.5" />
        {t('Changes in this conversation · {files}', { files: filesText(files) })}
        <ChevronRight aria-hidden className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
