import { useImperativeHandle, useMemo, useState } from 'react'
import type { Ref } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { ChangesNotice, TasksPlaceholder } from './ChangesNotice'
import { CompletionNotices } from './CompletionNotices'
import { INBOX } from './contract'
import { dayIn, groupTasks, todayProgress } from './groups'
import { ListActions } from './ListActions'
import { ListDialog } from './ListDialog'
import { QuickTask } from './QuickTask'
import { TaskEditor } from './TaskEditor'
import { TaskHeader } from './TaskHeader'
import { TaskGroups } from './TaskGroups'
import { filters, history, matchingTasks } from './filters'
import { TaskSidebar } from './TaskSidebar'
import { usePersonalTasks } from './usePersonalTasks'
import { useQuickTasks } from './useQuickTasks'

import type { Command, Item, TaskScope } from './contract'
import type { ListModal } from './ListDialog'
import './personal-tasks.css'
import './task-view.css'

type Modal = { kind: 'editor'; item?: Item } | ListModal
type PageProps = {
  scope: TaskScope
  teamName?: string
  beforeLeave?: Ref<(proceed: () => void) => void>
}
type Tasks = ReturnType<typeof usePersonalTasks>

export function PersonalTasksPage(props: PageProps) {
  const { server, teamId, userId } = props.scope

  return <ScopedPersonalTasks key={JSON.stringify([server, teamId, userId])} {...props} />
}

function ScopedPersonalTasks({ scope, teamName, beforeLeave }: PageProps) {
  const tasks = usePersonalTasks(scope)

  if (tasks.load.kind !== 'ready') return <TasksPlaceholder tasks={tasks} />

  return (
    <PersonalTasksContent
      key={tasks.accessVersion}
      tasks={tasks}
      load={tasks.load}
      teamName={teamName}
      beforeLeave={beforeLeave}
    />
  )
}

function PersonalTasksContent({
  tasks,
  load,
  teamName,
  beforeLeave,
}: {
  tasks: Tasks
  load: Extract<Tasks['load'], { kind: 'ready' }>
  teamName?: string
  beforeLeave?: PageProps['beforeLeave']
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('today')
  const [modal, setModal] = useState<Modal>()
  /** The open task has changes not saved. */
  const [dirty, setDirty] = useState(false)
  /** What the person asked for with changes not saved: done only after they agree to lose them. */
  const [leaving, setLeaving] = useState<{ to?: Modal; command?: Command; proceed?: () => void }>()
  useImperativeHandle(
    beforeLeave,
    () => (proceed) => {
      if (dirty) setLeaving({ proceed })
      else proceed()
    },
    [dirty],
  )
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
  const matching = useMemo(() => matchingTasks(items, search), [items, search])
  const groups = useMemo(
    () => groupTasks(matching, show, today, zone),
    [matching, show, today, zone],
  )
  const progress = useMemo(() => todayProgress(items, today, zone), [items, today, zone])
  const held = !tasks.canWrite || Boolean(tasks.pending)
  const targetList = selectedList?.id ?? INBOX
  const listName = (id: string) =>
    lists.find((list) => list.id === id)?.name ?? t('Inbox|personalTasks')
  const quick = useQuickTasks(tasks, (id) => setSavedTo(listName(id)))
  const blocked = held || tasks.busy || quick.waiting
  const editing = modal?.kind === 'editor' ? modal.item : undefined
  const replace = (next?: Modal, draft = false) => {
    tasks.clear()
    setDirty(draft)
    setLeaving(undefined)
    setModal(next)
  }
  const close = () => replace()
  const open = (next: Modal, agreed = false) => {
    const same = modal?.kind === 'editor' && next.kind === 'editor' && next.item?.id === editing?.id

    if (dirty && !same && !agreed) {
      setLeaving({ to: next })

      return
    }
    setSavedTo(undefined)
    // The open task again: what is typed stays, now over its newest version.
    replace(next, same && dirty)
  }
  const finish = (command: Command) => {
    if (command.kind === 'item.completion_notice') return
    const typedInField = quick.confirm(command.id)

    if (command.kind === 'item.create') {
      setSavedTo(listName(command.fields.listId))
      if (!command.fields.due && show !== 'all' && show !== 'undated')
        setFilter(command.fields.listId)
    }
    const own = editing
      ? command.id === editing.id
      : command.kind === 'item.create' && !typedInField

    // A change to something else leaves the open task, and what is typed in it, as they are.
    if (own || !dirty) close()
  }
  const send = (command: Command) => {
    void tasks.submit(command).then((ok) => {
      if (ok) finish(command)
    })
  }
  const openItem = useStableCallback((item: Item) => open({ kind: 'editor', item }))
  const sendRow = useStableCallback((command: Command) => {
    if (dirty && command.id === editing?.id) setLeaving({ command })
    else send(command)
  })
  const discard = ({ to, command, proceed }: NonNullable<typeof leaving>) => {
    if (proceed) {
      setLeaving(undefined)

      return proceed()
    }
    // The list may have been read again since the question: the task may be newer, or gone.
    const task = to && 'item' in to ? to : undefined
    const id = command?.id ?? task?.item?.id
    const item = items.find((entry) => entry.id === id)

    if (id && !item) close()
    else if (command) {
      setLeaving(undefined)
      send(command)
    } else if (to) open(task && item ? { ...task, item } : to, true)
    else close()
  }
  const notice = <ChangesNotice tasks={tasks} closeAfterRetry={finish} />
  const completion = <CompletionNotices tasks={tasks} blocked={blocked} task={editing} />
  const contextName = teamName ?? load.teamName
  return (
    <div className="personal-tasks" data-detail={modal?.kind === 'editor' ? '' : undefined}>
      <TaskSidebar
        today={today}
        zone={zone}
        search={search}
        setSearch={setSearch}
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
        <TaskHeader
          show={show}
          title={selected?.label ?? selectedList?.name ?? t('Inbox|personalTasks')}
          now={now}
          zone={zone}
          progress={progress}
          blocked={blocked}
          onNew={() => open({ kind: 'editor' })}
        />
        {show !== 'completed' && show !== 'archived' && (
          <QuickTask
            listId={
              quick.listId === INBOX || lists.some((list) => list.id === quick.listId)
                ? (quick.listId ?? INBOX)
                : targetList
            }
            lists={lists}
            chooseList={quick.chooseList}
            text={quick.text}
            setText={quick.edit}
            refused={quick.refused}
            refuse={quick.refuse}
            next={quick.next}
            now={now}
            today={today}
            zone={zone}
            blocked={held || (tasks.busy && quick.returned)}
            submit={(command) => {
              setSavedTo(undefined)
              quick.send(command)
            }}
          />
        )}
        {savedTo && (
          <p className="personal-task-saved" role="status">
            {t('Saved in {list}.', { list: savedTo })}
          </p>
        )}
        {!modal && notice}
        {!modal && <CompletionNotices tasks={tasks} blocked={blocked} onOpen={openItem} />}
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
          openItem={openItem}
          send={sendRow}
        />
      </section>
      {modal?.kind === 'editor' && (
        <TaskEditor
          key={editing?.id ?? 'new'}
          item={editing}
          initialList={targetList}
          initialDate={show === 'today' ? today : ''}
          lists={lists}
          blocks={snapshot.blocks ?? []}
          zone={zone}
          blocked={blocked}
          busy={tasks.busy}
          offsets={tasks.error?.offsets}
          notice={
            <>
              {notice}
              {completion}
            </>
          }
          features={features}
          dirty={dirty}
          setDirty={setDirty}
          leaving={
            leaving && {
              asked: leaving,
              blocked: leaving.command ? blocked : tasks.busy,
              discard: () => discard(leaving),
              keep: () => setLeaving(undefined),
            }
          }
          close={() => (dirty ? setLeaving({}) : close())}
          submit={send}
          reserve={tasks.submit}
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
