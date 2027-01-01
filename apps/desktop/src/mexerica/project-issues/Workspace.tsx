// A linked project the person can see: the header, filters, banners and the list or the board.
import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../i18n'

import { useIssueChange, useUpdateIssue } from './actions'
import { Banners } from './Banners'
import { displayChoices } from './choices'
import { BoardContext } from './context'
import { Header, HeaderActions } from './Header'
import { groupIssues } from './model'
import { IssueScreen } from './page/IssueScreen'
import { useTrail } from './page/useTrail'
import { Results } from './Results'
import { Toolbar } from './Toolbar'
import { useFreshness } from './useFreshness'
import { useIssueData, useOnline } from './useIssueData'
import { usePickers } from './usePickers'
import { useShortcuts } from './useShortcuts'
import { WorkspaceDialogs } from './WorkspaceDialogs'

import type { LinkState } from '../../../shared/mexerica/project-issues/model'
import type { Board } from './context'
import type { CreateStart } from './CreateDialog'
import type { Choices, GroupBy, View } from './model'
import type { ProjectIssuesProps } from './ProjectIssues'
import type { Where } from './queries'
import type { WorkspaceDialog } from './WorkspaceDialogs'

const START: Choices = { tab: 'all', chips: [], q: '', showDone: true }

const linkName = ({ kind, name }: { kind: string; name: string }) =>
  kind === 'all'
    ? t('Everything I can see')
    : kind === 'team'
      ? t('Team {name}', { name })
      : t('Project {name}', { name })

const toggled = (set: ReadonlySet<string>, key: string) => {
  const next = new Set(set)

  if (!next.delete(key)) next.add(key)

  return next
}

export function Workspace({
  at,
  state,
  props,
}: {
  at: Where
  state: Extract<LinkState, { access: 'ok' }>
  props: ProjectIssuesProps
}) {
  const [choices, setChoices] = useState<Choices>(START)
  const [view, setView] = useState<View>('list')
  const [groupBy, setGroupBy] = useState<GroupBy>('state')
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [dialog, setDialog] = useState<WorkspaceDialog>()
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const trail = useTrail(root, props.issueId, props.onIssueChange)
  const online = useOnline()
  const data = useIssueData(at, choices)
  const { update, saving } = useUpdateIssue(at)
  const change = useIssueChange(at)
  const meta = data.meta.data
  const canWrite = state.canWrite && online
  const pickers = usePickers({ at, data, choices, setChoices, update, change })
  const canCreate = canWrite && Boolean(meta?.teams.length)
  const create = (start: CreateStart = {}) => {
    if (canCreate) setDialog({ create: start })
  }
  const retry = (sessionIds: string[]) => {
    for (const sessionId of sessionIds)
      change.mutate({
        op: { kind: 'projectIssueRetry', projectId: at.projectId, sessionId },
        failed: t('Could not update Linear'),
      })
  }
  const consent = (allowed: boolean, about?: { create: boolean } | { creating: true }) =>
    change.mutate({
      op: {
        kind: 'projectIssueConsent',
        projectId: at.projectId,
        allowed,
        generation: state.link.generation,
        ...about,
      },
      failed: t('Could not save'),
    })
  const creationConsent = (create: boolean) => consent(true, { create })
  // A server that does not ask about creating issues does not know the field either.
  const creates = state.link.sync.createIssue && state.create !== undefined
  const ask =
    !state.canWrite || !state.link.sync.enabled
      ? undefined
      : state.consent === 'unset'
        ? 'updates'
        : state.askCreate
          ? 'create'
          : undefined
  const display = (anchor: Element) =>
    pickers.show({
      anchor,
      label: t('Display'),
      choices: displayChoices(view, groupBy, choices.showDone),
      onPick: (value) => {
        pickers.close()
        if (value === 'done') setChoices((now) => ({ ...now, showDone: !now.showDone }))
        else if (value.startsWith('view:')) setView(value.slice(5) as View)
        else {
          setGroupBy(value.slice(6) as GroupBy)
          setView('list')
        }
      },
    })

  useShortcuts(root, {
    create: () => create(),
    help: () => setDialog('keys'),
    view: () => setView((now) => (now === 'list' ? 'board' : 'list')),
    search: () => search.current?.focus(),
    filter: pickers.filter,
    pick: (property, id, anchor) => {
      const issue = data.issues.find((each) => each.id === id)

      if (issue && canWrite) pickers.property(property, issue, anchor)
    },
    mine: (id) => {
      const issue = data.issues.find((each) => each.id === id)

      if (issue && canWrite && meta)
        update({ issue, changes: { assigneeId: meta.viewer.id }, shown: { assignee: meta.viewer } })
    },
  })

  const board: Board = {
    at,
    meta,
    canWrite,
    saving,
    tasks: data.byIssue,
    bots: data.bots,
    running: data.running,
    expanded,
    current: props.issueId,
    toggle: (key) => setExpanded((now) => toggled(now, key)),
    open: trail.enter,
    pick: pickers.property,
    retry: (sessionId) => retry([sessionId]),
  }
  const groups = useMemo(() => groupIssues(data.top, groupBy, meta), [data.top, groupBy, meta])
  const failed = data.tasks.some((task) => task.own && task.sync === 'failed')
  const freshness = useFreshness(data.list.dataUpdatedAt, state.link.sync.enabled)
  const name = linkName(state.link)
  const clear = () => setChoices(START)

  const actions = (
    <HeaderActions
      linkName={name}
      linkState={freshness}
      failed={failed}
      view={view}
      onSettings={() => setDialog('settings')}
      onView={() => setView(view === 'list' ? 'board' : 'list')}
      onKeys={() => setDialog('keys')}
      onCreate={canCreate ? () => create() : undefined}
    />
  )

  return (
    <BoardContext.Provider value={board}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={root}
          inert={Boolean(props.issueId)}
          className={`flex min-h-0 flex-1 flex-col ${props.issueId ? 'invisible' : ''}`}
        >
          {props.actionsIn === undefined ? (
            <Header projectName={props.projectName} onBack={props.onBack}>
              {actions}
            </Header>
          ) : (
            props.actionsIn && createPortal(actions, props.actionsIn)
          )}
          <Toolbar
            tab={choices.tab}
            chips={choices.chips}
            q={choices.q}
            searchRef={search}
            onTab={(tab) => setChoices((now) => ({ ...now, tab }))}
            onSearch={(q) => setChoices((now) => ({ ...now, q }))}
            onRemove={(chip) =>
              setChoices((now) => ({ ...now, chips: now.chips.filter((each) => each !== chip) }))
            }
            onClear={clear}
            onFilter={pickers.filter}
            onDisplay={display}
          />
          <Banners
            offline={!online}
            stale={data.list.isError && Boolean(data.list.data)}
            readOnly={!state.canWrite}
            byRole={state.readOnly === 'role'}
            tasks={data.tasks}
            issues={data.issues}
            ask={ask}
            creates={creates}
            viewer={meta?.viewer ?? null}
            saving={change.isPending}
            onConnect={props.onConnectLinear}
            onConsent={
              ask === 'create'
                ? creationConsent
                : (allowed) => consent(allowed, allowed && creates ? { creating: true } : undefined)
            }
            onRetry={retry}
            onChoose={pickers.task}
          />
          <div className="min-h-0 flex-1 overflow-auto pb-7 scrollbar-thin">
            <Results
              data={data}
              view={view}
              groups={groups}
              showDone={choices.showDone}
              closed={closed}
              name={name}
              onFold={(key) => setClosed((now) => toggled(now, key))}
              onCreate={canCreate ? create : undefined}
              onMove={(issue, column) =>
                update({ issue, changes: { stateId: column.key }, shown: { state: column.state! } })
              }
              onClear={clear}
            />
          </div>
        </div>
        {props.issueId && (
          <IssueScreen
            issueId={props.issueId}
            trail={trail}
            order={groups.flatMap((group) => group.issues.map((issue) => issue.id))}
            writes={state.link.sync.enabled && state.consent === 'yes'}
            offline={!online}
            readOnly={!state.canWrite}
            byRole={state.readOnly === 'role'}
            onGo={props.onIssueChange}
            onCreate={() => create()}
            onHelp={() => setDialog('keys')}
            onOpenTask={props.onOpenTask}
          />
        )}
      </div>
      <WorkspaceDialogs
        at={at}
        state={state}
        props={props}
        name={name}
        dialog={dialog}
        setDialog={setDialog}
        pickers={pickers}
        change={change}
        meta={meta}
        onConsent={(allowed) => consent(allowed)}
        onCreateConsent={creationConsent}
      />
    </BoardContext.Provider>
  )
}
