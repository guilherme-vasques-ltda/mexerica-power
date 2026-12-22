import { t } from '../../i18n'

import { DoneLine } from './DoneLine'
import { useActionUndo } from './queries'
import { UndoAction } from './UndoAction'

import type { ActedLineItem } from './acted'

function sentence({ kind, title, change: { from, to } }: ActedLineItem) {
  return kind === 'rename'
    ? t('Conversation renamed: {from} → {to}', { from, to })
    : t('New face for {name}: {from} → {to}', { name: title, from, to })
}

/** One line for a new name or face a Bot or Berga set without asking, with its undo. */
export function ActedLine({ item }: { item: ActedLineItem }) {
  const undo = useActionUndo(item)

  return (
    <DoneLine text={sentence(item)} undone={undo.state === 'undone'}>
      <UndoAction teamId={item.teamId} kind={item.kind} undo={undo} />
    </DoneLine>
  )
}
