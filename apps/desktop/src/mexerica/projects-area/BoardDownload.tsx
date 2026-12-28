import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { downloadBoard } from './board-export'
import { stateLabel } from './model'
import { boardStates } from './view-state'

import type { AreaGroupView, AreaTask } from './model'

export function BoardDownload({
  title,
  tasks,
  groups,
}: {
  title: string
  tasks: AreaTask[]
  groups?: AreaGroupView[]
}) {
  const save = () =>
    downloadBoard(
      title,
      groups ??
        boardStates(tasks).map((state) => ({
          name: stateLabel(state),
          tasks: tasks.filter((task) => task.state === state),
        })),
    )

  return (
    <Button variant="secondary" size="sm" onClick={save} disabled={!tasks.length}>
      {t('Download HTML')}
    </Button>
  )
}
