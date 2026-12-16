import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CircleCheck,
  Clock3,
  List as ListIcon,
  Pencil,
  Plus,
  Sun,
} from 'lucide-react'
import { useState } from 'react'

import { locale, t } from '../../i18n'

import { ChangesNotice } from './ChangesNotice'
import { INBOX } from './contract'
import { dayIn, groupTasks } from './groups'
import { ListDialog } from './ListDialog'
import { TaskEditor } from './TaskEditor'
import { TaskRow } from './TaskRow'
import { usePersonalTasks } from './usePersonalTasks'

import type { Command, Item, TaskScope } from './contract'
import type { ListModal } from './ListDialog'
import './personal-tasks.css'

type Modal = { kind: 'editor'; item?: Item } | ListModal

const filters = () => [
  { key: 'today', label: t('Today'), icon: Sun },
  { key: 'upcoming', label: t('Upcoming days'), icon: CalendarDays },
  { key: 'all', label: t('All|personalTasks'), icon: ListIcon },
  { key: 'undated', label: t('No date'), icon: Clock3 },
  { key: 'completed', label: t('Completed|personalTasks'), icon: CircleCheck },
]

function labels() {
  return {
    overdue: t('Overdue|personalTasks'),
    timed: t('With a time'),
    flexible: t('When there is time'),
    completed: t('Completed|personalTasks'),
  }
}

export function PersonalTasksPage({ scope, teamName }: { scope: TaskScope; teamName?: string }) {
  const tasks = usePersonalTasks(scope)
  const [filter, setFilter] = useState('today')
  const [modal, setModal] = useState<Modal>()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const now = new Date()
  const today = dayIn(now, zone)

  if (tasks.load.kind !== 'ready') {
    const message =
      !tasks.online || tasks.load.kind === 'unreachable'
        ? t('My tasks needs a connection. No tasks are saved on this device.')
        : tasks.load.kind === 'denied'
          ? t('My tasks is not available for this account and team.')
          : t('Loading my tasks…')

    return (
      <section className="personal-tasks-placeholder" aria-label={t('My tasks')}>
        <h1>{t('My tasks')}</h1>
        <p role="status">{message}</p>
        {tasks.load.kind !== 'loading' && (
          <button type="button" disabled={!tasks.online} onClick={() => void tasks.reload()}>
            {t('Try again')}
          </button>
        )}
      </section>
    )
  }

  const { snapshot } = tasks.load
  const { lists, items } = snapshot
  const mainFilters = filters()
  const selectedList = lists.find(({ id }) => id === filter)
  const selected = mainFilters.find(({ key }) => key === filter)
  const show = selectedList?.id ?? selected?.key ?? INBOX
  const groups = groupTasks(items, show, today, zone)
  const blocked = !tasks.online || tasks.busy || Boolean(tasks.pending)
  const listIndex = lists.findIndex(({ id }) => id === show)
  const close = () => {
    setModal(undefined)
    tasks.clear()
  }
  const open = (next: Modal) => {
    tasks.clear()
    setModal(next)
  }
  const finish = (command?: Command) => {
    if (command?.kind === 'item.create' && !command.fields.due) setFilter(command.fields.listId)
    close()
  }
  const send = (command: Command) => {
    void tasks.submit(command).then((ok) => {
      if (ok) finish(command)
    })
  }
  const notice = <ChangesNotice tasks={tasks} closeAfterRetry={() => finish(tasks.pending)} />
  const contextName = teamName ?? tasks.load.teamName

  return (
    <div className="personal-tasks">
      <nav className="personal-task-sidebar" aria-label={t('My tasks filters')}>
        <h2>{t('My tasks')}</h2>
        <p className="personal-task-context">
          {contextName ? t('Private · {team}', { team: contextName }) : t('Private in this team')}
        </p>
        {mainFilters.map(({ key, label, icon: Icon }) => (
          <button
            type="button"
            key={key}
            aria-pressed={show === key}
            onClick={() => setFilter(key)}
          >
            <Icon size={17} aria-hidden />
            {label}
          </button>
        ))}
        <div className="personal-task-lists-heading">
          <h3>{t('Lists')}</h3>
          <button
            type="button"
            aria-label={t('New list')}
            title={t('New list')}
            disabled={blocked}
            onClick={() => open({ kind: 'list' })}
          >
            <Plus size={17} aria-hidden />
          </button>
        </div>
        {[{ id: INBOX, name: t('Inbox|personalTasks') }, ...lists].map(({ id, name }) => (
          <button type="button" key={id} aria-pressed={show === id} onClick={() => setFilter(id)}>
            <ListIcon size={16} aria-hidden />
            <span>{name}</span>
            <small aria-hidden>
              {items.filter((item) => item.listId === id && !item.completedAt).length}
            </small>
          </button>
        ))}
      </nav>
      <section className="personal-task-content" aria-label={t('My tasks')}>
        <header className="personal-task-header">
          <div>
            <h1>{selected?.label ?? selectedList?.name ?? t('Inbox|personalTasks')}</h1>
            {show === 'today' && (
              <p>
                {new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: zone }).format(now)}
              </p>
            )}
            {show === 'upcoming' && <p>{t('Next 7 days')}</p>}
          </div>
          <button
            className="personal-task-primary"
            type="button"
            disabled={blocked}
            onClick={() => open({ kind: 'editor' })}
          >
            <Plus size={18} aria-hidden />
            {t('New task')}
          </button>
        </header>
        {!modal && notice}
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
        {groups.length === 0 && (
          <p className="personal-task-empty">{t('No tasks in this view.')}</p>
        )}
        {groups.map(({ key, items: rows }) => (
          <section key={key} className="personal-task-group">
            <h2>
              {key === 'timed' ? (
                <Clock3 size={18} aria-hidden />
              ) : key === 'completed' ? (
                <CircleCheck size={18} aria-hidden />
              ) : (
                <Sun size={18} aria-hidden />
              )}
              {labels()[key]} <small>{rows.length}</small>
            </h2>
            <ul>
              {rows.map((item) => (
                <TaskRow
                  key={item.id}
                  item={item}
                  lists={lists}
                  zone={zone}
                  blocked={blocked}
                  open={() => open({ kind: 'editor', item })}
                  change={() =>
                    send({
                      kind: item.completedAt ? 'item.reopen' : 'item.complete',
                      id: item.id,
                      baseRev: item.rev,
                    })
                  }
                />
              ))}
            </ul>
          </section>
        ))}
      </section>
      {modal?.kind === 'editor' && (
        <TaskEditor
          item={modal.item}
          initialList={selectedList?.id ?? INBOX}
          lists={lists}
          zone={zone}
          blocked={blocked}
          busy={tasks.busy}
          offsets={tasks.error?.offsets}
          notice={notice}
          close={close}
          submit={send}
          remove={(item) => open({ kind: 'deleteItem', item })}
        />
      )}
      {modal && modal.kind !== 'editor' && (
        <ListDialog
          modal={modal}
          snapshot={snapshot}
          blocked={blocked}
          busy={tasks.busy}
          close={close}
          send={send}
          notice={notice}
        />
      )}
    </div>
  )
}
