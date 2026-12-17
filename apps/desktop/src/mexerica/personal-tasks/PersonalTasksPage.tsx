import {
  Archive,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CalendarRange,
  CircleCheck,
  Clock3,
  Inbox,
  List as ListIcon,
  ListTodo,
  Pencil,
  Plus,
  Sun,
} from 'lucide-react'
import { useState } from 'react'

import { locale, t } from '../../i18n'

import { ChangesNotice, TasksPlaceholder } from './ChangesNotice'
import { INBOX } from './contract'
import { dayIn, groupTasks, todayProgress } from './groups'
import { ListDialog } from './ListDialog'
import { TaskEditor } from './TaskEditor'
import { TaskRow } from './TaskRow'
import { usePersonalTasks } from './usePersonalTasks'

import type { Command, Item, TaskScope } from './contract'
import type { GroupKey } from './groups'
import type { ListModal } from './ListDialog'
import './personal-tasks.css'

type Modal = { kind: 'editor'; item?: Item } | ListModal

const filters = () => [
  { key: 'today', label: t('Today'), icon: Sun },
  { key: 'upcoming', label: t('Upcoming days'), icon: CalendarRange },
  { key: 'all', label: t('All|personalTasks'), icon: ListTodo },
  { key: 'undated', label: t('No date'), icon: Clock3 },
]
const history = () => [
  { key: 'completed', label: t('Completed|personalTasks'), icon: CircleCheck },
  { key: 'archived', label: t('Archived|personalTasks'), icon: Archive },
]

function labels(): Record<GroupKey, string> {
  return {
    overdue: t('Overdue|personalTasks'),
    timed: t('With a time'),
    flexible: t('When there is time'),
    later: t('Later|personalTasks'),
    completed: t('Completed|personalTasks'),
    archived: t('Archived|personalTasks'),
  }
}

const groupIcon = (key: GroupKey) => {
  switch (key) {
    case 'timed':
      return <Clock3 size={18} aria-hidden />
    case 'completed':
      return <CircleCheck size={18} aria-hidden />
    case 'archived':
      return <Archive size={18} aria-hidden />
    case 'later':
      return <CalendarDays size={18} aria-hidden />
    default:
      return <Sun size={18} aria-hidden />
  }
}

type PageProps = { scope: TaskScope; teamName?: string }
type Tasks = ReturnType<typeof usePersonalTasks>

export function PersonalTasksPage(props: PageProps) {
  const { server, teamId, userId } = props.scope

  return <ScopedPersonalTasks key={JSON.stringify([server, teamId, userId])} {...props} />
}

function ScopedPersonalTasks({ scope, teamName }: PageProps) {
  const tasks = usePersonalTasks(scope)

  if (tasks.load.kind !== 'ready') return <TasksPlaceholder tasks={tasks} />

  return (
    <PersonalTasksContent
      key={tasks.accessVersion}
      tasks={tasks}
      load={tasks.load}
      teamName={teamName}
    />
  )
}

function PersonalTasksContent({
  tasks,
  load,
  teamName,
}: {
  tasks: Tasks
  load: Extract<Tasks['load'], { kind: 'ready' }>
  teamName?: string
}) {
  const [filter, setFilter] = useState('today')
  const [modal, setModal] = useState<Modal>()
  const [quick, setQuick] = useState('')
  const [savedTo, setSavedTo] = useState<string>()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const now = new Date()
  const today = dayIn(now, zone)
  const { snapshot, features } = load
  const { lists, items } = snapshot
  const mainFilters = filters()
  const historyFilters = history().filter(
    ({ key }) => key !== 'archived' || features.has('archive'),
  )
  const selectedList = lists.find(({ id }) => id === filter)
  const selected = [...mainFilters, ...historyFilters].find(({ key }) => key === filter)
  const show = selectedList?.id ?? selected?.key ?? INBOX
  const groups = groupTasks(items, show, today, zone)
  const progress = todayProgress(items, today, zone)
  const blocked = !tasks.canWrite || tasks.busy || Boolean(tasks.pending)
  const listIndex = lists.findIndex(({ id }) => id === show)
  const targetList = selectedList?.id ?? INBOX
  const listName = (id: string) =>
    lists.find((list) => list.id === id)?.name ?? t('Inbox|personalTasks')
  const editing = modal?.kind === 'editor' ? modal.item : undefined
  const close = () => {
    setModal(undefined)
    tasks.clear()
  }
  const open = (next: Modal) => {
    tasks.clear()
    setSavedTo(undefined)
    setModal(next)
  }
  const finish = (command?: Command) => {
    if (command?.kind === 'item.create') {
      setSavedTo(listName(command.fields.listId))
      if (!command.fields.due && show !== 'all' && show !== 'undated')
        setFilter(command.fields.listId)
    }
    close()
  }
  const send = (command: Command) => {
    void tasks.submit(command).then((ok) => {
      if (ok) finish(command)
    })
  }
  const notice = <ChangesNotice tasks={tasks} closeAfterRetry={() => finish(tasks.pending)} />
  const contextName = teamName ?? load.teamName
  const navButton = ({ key, label, icon: Icon }: ReturnType<typeof filters>[number]) => (
    <button type="button" key={key} aria-pressed={show === key} onClick={() => setFilter(key)}>
      <Icon size={17} aria-hidden />
      {label}
    </button>
  )

  return (
    <div className="personal-tasks" data-detail={modal?.kind === 'editor' ? '' : undefined}>
      <nav className="personal-task-sidebar" aria-label={t('My tasks filters')}>
        <h2>{t('My tasks')}</h2>
        <p className="personal-task-context">
          {contextName ? t('Private · {team}', { team: contextName }) : t('Private in this team')}
        </p>
        {mainFilters.map(navButton)}
        <div className="personal-task-lists-heading">
          <h3>{t('Lists')}</h3>
        </div>
        {[{ id: INBOX, name: t('Inbox|personalTasks') }, ...lists].map(({ id, name }) => (
          <button type="button" key={id} aria-pressed={show === id} onClick={() => setFilter(id)}>
            {id === INBOX ? <Inbox size={16} aria-hidden /> : <ListIcon size={16} aria-hidden />}
            <span>{name}</span>
            <small aria-hidden>
              {
                items.filter((item) => item.listId === id && !item.completedAt && !item.archivedAt)
                  .length
              }
            </small>
          </button>
        ))}
        <button
          type="button"
          className="personal-task-new-list"
          disabled={blocked}
          onClick={() => open({ kind: 'list' })}
        >
          <Plus size={16} aria-hidden />
          {t('New list')}
        </button>
        <div className="personal-task-lists-heading">
          <h3>{t('History|personalTasks')}</h3>
        </div>
        {historyFilters.map(navButton)}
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
        {show === 'today' && progress.total > 0 && (
          <div className="personal-task-progress">
            <progress
              max={progress.total}
              value={progress.done}
              aria-label={t('Today’s progress')}
            />
            <span>
              {t('{done} of {total} done today', {
                done: String(progress.done),
                total: String(progress.total),
              })}
            </span>
          </div>
        )}
        {show !== 'completed' && show !== 'archived' && (
          <form
            className="personal-task-quick"
            onSubmit={(event) => {
              event.preventDefault()
              const title = quick.trim()

              if (!title || blocked) return
              const command: Command = {
                kind: 'item.create',
                id: crypto.randomUUID(),
                fields: {
                  title,
                  listId: targetList,
                  priority: 'none',
                  due: show === 'today' ? { date: today } : null,
                },
              }

              setSavedTo(undefined)
              void tasks.submit(command).then((ok) => {
                if (!ok) return
                setQuick('')
                setSavedTo(listName(targetList))
              })
            }}
          >
            <Plus size={17} aria-hidden />
            <input
              value={quick}
              maxLength={300}
              disabled={blocked}
              aria-label={t('Add a task')}
              placeholder={
                show === 'today' ? t('Add a task for today') : t('Add a task and press Enter')
              }
              onChange={(event) => setQuick(event.target.value)}
            />
          </form>
        )}
        {savedTo && (
          <p className="personal-task-saved" role="status">
            {t('Saved in {list}.', { list: savedTo })}
          </p>
        )}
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
        {groups.map(({ key, items: rows }) => {
          const list = (
            <ul>
              {rows.map((item) => (
                <TaskRow
                  key={item.id}
                  item={item}
                  lists={lists}
                  zone={zone}
                  blocked={blocked}
                  selected={editing?.id === item.id}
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
          )
          const title = (
            <>
              {groupIcon(key)}
              {labels()[key]} <small>{rows.length}</small>
            </>
          )

          return key === 'later' ? (
            <details key={key} className="personal-task-group">
              <summary>{title}</summary>
              {list}
            </details>
          ) : (
            <section key={key} className="personal-task-group">
              <h2>{title}</h2>
              {list}
            </section>
          )
        })}
      </section>
      {modal?.kind === 'editor' && (
        <TaskEditor
          key={editing?.id ?? 'new'}
          item={editing}
          initialList={targetList}
          initialDate={show === 'today' ? today : ''}
          lists={lists}
          zone={zone}
          blocked={blocked}
          busy={tasks.busy}
          offsets={tasks.error?.offsets}
          notice={notice}
          features={features}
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
