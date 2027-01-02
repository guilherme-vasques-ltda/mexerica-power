import { ArrowDown, ArrowUp, Pencil } from 'lucide-react'

import { t } from '../../i18n'

import type { Command, List } from './contract'
import type { ListModal } from './ListDialog'

export function ListActions({
  selectedList,
  lists,
  blocked,
  open,
  send,
}: {
  selectedList?: List
  lists: readonly List[]
  blocked: boolean
  open: (modal: ListModal) => void
  send: (command: Command) => void
}) {
  const listIndex = lists.findIndex(({ id }) => id === selectedList?.id)

  return (
    <>
      {selectedList && (
        <div className="personal-task-list-actions">
          <button
            type="button"
            disabled={blocked}
            onClick={() => open({ kind: 'list', list: selectedList })}
          >
            <Pencil size={14} aria-hidden />
            {t('Rename list')}
          </button>
          <button
            type="button"
            disabled={blocked || listIndex <= 0}
            onClick={() =>
              send({
                kind: 'list.move',
                id: selectedList.id,
                baseRev: selectedList.rev,
                direction: 'up',
              })
            }
          >
            <ArrowUp size={15} aria-hidden />
            {t('Move up')}
          </button>
          <button
            type="button"
            disabled={blocked || listIndex >= lists.length - 1}
            onClick={() =>
              send({
                kind: 'list.move',
                id: selectedList.id,
                baseRev: selectedList.rev,
                direction: 'down',
              })
            }
          >
            <ArrowDown size={15} aria-hidden />
            {t('Move down')}
          </button>
          <button
            type="button"
            disabled={blocked}
            onClick={() => open({ kind: 'deleteList', list: selectedList })}
          >
            {t('Delete list')}
          </button>
        </div>
      )}
    </>
  )
}
