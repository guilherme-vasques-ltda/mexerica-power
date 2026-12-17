import { Plus } from 'lucide-react'
import { useState } from 'react'

import { locale, t } from '../../i18n'

import { ChangesNotice, TasksPlaceholder } from './ChangesNotice'
import { INBOX } from './contract'
import { dayIn, groupTasks, todayProgress } from './groups'
import { ListActions } from './ListActions'
import { ListDialog } from './ListDialog'
import { TaskEditor } from './TaskEditor'
import { TaskGroups } from './TaskGroups'
import { filters, history } from './filters'
import { TaskSidebar } from './TaskSidebar'
import { usePersonalTasks } from './usePersonalTasks'

import type { Command, Item, TaskScope } from './contract'
import type { ListModal } from './ListDialog'
import './personal-tasks.css'

type Modal = { kind: 'editor'; item?: Item } | ListModal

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

  return (
    <div className="personal-tasks" data-detail={modal?.kind === 'editor' ? '' : undefined}>
      <TaskSidebar
        show={show}
        items={items}
        lists={lists}
        features={features}
        contextName={contextName}
        blocked={blocked}
        setFilter={setFilter}
        newList={() => open({ kind: 'list' })}
      />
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
        <ListActions
          selectedList={selectedList}
          lists={lists}
          blocked={blocked}
          open={open}
          send={send}
        />
        {groups.length === 0 && (
          <p className="personal-task-empty">{t('No tasks in this view.')}</p>
        )}
        <TaskGroups
          groups={groups}
          lists={lists}
          zone={zone}
          blocked={blocked}
          editing={editing}
          openItem={(item) => open({ kind: 'editor', item })}
          send={send}
        />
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
