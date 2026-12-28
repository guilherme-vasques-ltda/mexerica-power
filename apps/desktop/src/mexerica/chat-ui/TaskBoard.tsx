import { ChevronDown, Circle, CircleCheck, CircleDashed, UserRound } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { PlanningCard } from './PlanningCard'
import { useArrangement } from './useArrangement'

import type { TaskBoardBlock } from '@mexerica/chat-ui'

/** A proposed board has its own local stages. It never edits the team's tasks. */
export function TaskBoard({ block }: { block: TaskBoardBlock }) {
  const { title, columns } = block.props
  const tasks = columns.flatMap(({ tasks }, lane) => tasks.map((task) => ({ ...task, lane })))
  const { root, positions, change, undo } = useArrangement(tasks.map((task) => task.lane))
  const lanes = columns.map(({ label }, lane) => ({
    label,
    tasks: tasks.map((task, id) => ({ ...task, id })).filter(({ id }) => positions[id] === lane),
  }))
  const summary = lanes
    .map(({ label, tasks }) =>
      [
        label,
        ...tasks.map((task) => '• ' + [task.label, task.owner].filter(Boolean).join(' · ')),
      ].join('\n'),
    )
    .join('\n\n')

  function move(id: number, lane: number) {
    change(
      positions.map((value, i) => (i === id ? lane : value)),
      id,
    )
    announce(`${tasks[id].label} · ${columns[lane].label}`)
  }

  return (
    <PlanningCard type={block.type} title={title} summary={summary} undo={undo}>
      <div
        ref={root}
        className={
          columns.length === 2
            ? 'grid grid-cols-1 gap-2 @[320px]:grid-cols-2'
            : columns.length === 3
              ? 'grid grid-cols-1 gap-2 @[420px]:grid-cols-3'
              : 'grid grid-cols-1 gap-2 @[320px]:grid-cols-2 @[550px]:grid-cols-4'
        }
      >
        {lanes.map(({ label, tasks }, lane) => {
          const Stage = lane === 0 ? Circle : lane === lanes.length - 1 ? CircleCheck : CircleDashed

          return (
            <section key={label} className="min-w-0 rounded-[10px] bg-surface-sunken p-2">
              <h4 className="flex items-center gap-1.5 px-1 py-1 text-[12.5px] font-semibold text-secondary">
                <Stage
                  aria-hidden
                  className={
                    lane === lanes.length - 1
                      ? 'size-3.5 shrink-0 text-status-success'
                      : lane === 0
                        ? 'size-3.5 shrink-0'
                        : 'size-3.5 shrink-0 text-data-1'
                  }
                />
                <span dir="auto" className="min-w-0 break-words">
                  {label}
                </span>
                <span className="ms-auto font-normal tabular-nums text-tertiary">
                  {tasks.length}
                </span>
              </h4>
              {tasks.map(({ label, owner, id }) => (
                <Menu key={id}>
                  <MenuTrigger
                    data-place={id}
                    className="mt-2 flex w-full cursor-pointer items-start gap-1 rounded-lg bg-surface-raised p-2.5 text-start outline-none transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <span className="block font-medium" dir="auto">
                        {label}
                      </span>
                      {owner && (
                        <span
                          dir="auto"
                          className="mt-1.5 flex items-center gap-1 text-[12px] text-secondary"
                        >
                          <UserRound aria-hidden className="size-3 shrink-0" />
                          <span className="min-w-0 break-words">{owner}</span>
                        </span>
                      )}
                    </span>
                    <ChevronDown aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
                  </MenuTrigger>
                  <MenuContent className="max-w-72">
                    <p className="px-2.5 py-1.5 text-[12px] text-tertiary">{t('Move to')}</p>
                    {columns.map(({ label }, to) => (
                      <MenuItem
                        key={label}
                        selected={to === lane}
                        disabled={to === lane}
                        onClick={() => move(id, to)}
                      >
                        <span dir="auto" className="break-words">
                          {label}
                        </span>
                      </MenuItem>
                    ))}
                  </MenuContent>
                </Menu>
              ))}
            </section>
          )
        })}
      </div>
    </PlanningCard>
  )
}
