// What an Agent started from a chat of the project: the Trabalho with its parts, or one line of it
// while the tree beside the chat already shows them.
import { clsx } from 'clsx'
import { ChevronRight, Square } from 'lucide-react'
import { useContext, useId } from 'react'

import { ThreadBadge } from '../../../components/agent/panel/ThreadBadge'
import { threadBadgeInfo } from '../../../components/agent/panel/threadBadges'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { AgentExchangeButton } from '../../agent-exchanges/AgentExchangeButton'
import { PartLine } from '../../delegation-card/PartLine'
import { PART_STATUSES, wordTone } from '../../delegation-card/partStatusView'
import { ProgressWheel } from '../../delegation-card/ProgressWheel'
import { BranchSummary } from '../../work-tree/BranchSummary'
import { readyOf } from '../../work-tree/ready'
import { useWorkTreeActions } from '../../work-tree/useWorkTreeActions'

import { StartedWorkContext } from './startedWorkContext'

import type { ProjectWork } from './projectWork'
import type { ComponentProps } from 'react'

const titleOf = ({ conversation }: ProjectWork) =>
  conversation.title || conversation.firstMessage || t('Untitled task')

/** What a part says of itself: what it needs, else how much of it is ready. */
function Standing({ node, split }: { node: ProjectWork; split: boolean }) {
  const { ends = [node.state], inside, state } = node

  if (!split) return <>{PART_STATUSES[state].label()}</>

  return inside === 'waiting' || inside === 'failed' ? (
    <BranchSummary ends={ends} most={1} />
  ) : (
    <span className="text-secondary">{readyOf(ends)}</span>
  )
}

function WorkLine({
  node,
  split,
  onPress,
}: {
  node: ProjectWork
  split: boolean
  onPress: () => void
}) {
  const { ends = [node.state], state } = node
  const { Icon, tone, label } = PART_STATUSES[state]

  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-line-control bg-surface-raised px-3 py-2 text-start outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
    >
      {split ? (
        <ProgressWheel statuses={ends} className="size-7" />
      ) : (
        <span className="flex w-7 shrink-0 justify-center">
          <Icon
            aria-hidden
            className={clsx('size-5', tone, state === 'running' && 'motion-safe:animate-spin')}
          />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[13.5px] font-semibold text-main">
          {titleOf(node)}
        </span>
        <span className="block text-[12.5px] tabular-nums text-secondary">
          {split ? (
            <BranchSummary ends={ends} ready />
          ) : (
            <span className={wordTone(state)}>{label()}</span>
          )}
        </span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary rtl:-scale-x-100" />
    </button>
  )
}

function WorkCard({
  teamId,
  node,
  nodes,
  onOpen,
}: {
  teamId: string
  node: ProjectWork
  nodes: readonly ProjectWork[]
  onOpen: (id: string) => void
}) {
  const titleId = useId()
  const actions = useWorkTreeActions({ teamId, nodes, onOpen, onActed: () => {} })
  const canStop = actions.canStop(node)
  const { ends = [node.state], conversation } = node
  const under = (id: string) => nodes.filter(({ parentId }) => parentId === id)

  return (
    <section
      aria-labelledby={titleId}
      className="@container min-w-0 flex-1 rounded-xl border border-line-control bg-surface-raised p-2"
    >
      <button
        type="button"
        onClick={() => onOpen(conversation.sessionId)}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <ProgressWheel statuses={ends} />
        <span
          id={titleId}
          role="heading"
          aria-level={3}
          className="min-w-0 break-words text-[15px] font-semibold text-main"
        >
          {titleOf(node)}
        </span>
      </button>
      <ul>
        {under(conversation.sessionId).map((part) => {
          const { sessionId } = part.conversation
          const split = under(sessionId).length > 0

          return (
            <PartLine
              key={sessionId}
              status={part.state}
              ends={split ? part.ends : undefined}
              title={titleOf(part)}
              reason={part.state === 'failed' ? part.note : undefined}
              standing={<Standing node={part} split={split} />}
              who={part.face ?? { id: sessionId }}
              onOpen={() => onOpen(sessionId)}
              action={
                canStop
                  ? actions.canStop(part) && (
                      <IconButton
                        size="sm"
                        icon={<Square aria-hidden />}
                        label={t('Stop “{title}”', { title: titleOf(part) })}
                        onClick={() => actions.onStop({ ...part, hasChildren: split })}
                      />
                    )
                  : undefined
              }
              below={actions.below(part)}
            />
          )
        })}
      </ul>
      <div className="flex items-center gap-3 px-2 pt-2 pb-1">
        <p role="status" className="min-w-0 flex-1 text-[13px] tabular-nums text-secondary">
          <BranchSummary ends={ends} ready />
        </p>
        {canStop && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => actions.onStop({ ...node, hasChildren: true })}
          >
            {t('Stop all|tasks')}
          </Button>
        )}
      </div>
      {actions.below(node)}
    </section>
  )
}

/** Outside a project, or before the project lists it, the Trabalho keeps the badge it always had. */
export function StartedWork(badge: ComponentProps<typeof ThreadBadge>) {
  const project = useContext(StartedWorkContext)
  const info = threadBadgeInfo(badge.part)
  const node =
    info?.verb === 'started' && !info.pending
      ? project?.nodes.find(({ conversation }) => conversation.sessionId === info.threadId)
      : undefined

  if (!project || !node) return <ThreadBadge {...badge} />
  const { onOpen, onShow } = project
  const { sessionId } = node.conversation
  const split = project.nodes.some(({ parentId }) => parentId === sessionId)
  const line = (press: (id: string) => void) => (
    <WorkLine node={node} split={split} onPress={() => press(sessionId)} />
  )
  const card = (
    <WorkCard teamId={project.teamId} node={node} nodes={project.nodes} onOpen={onOpen} />
  )

  return (
    <div className="t-chat-card-in my-1 flex max-w-[640px] items-start gap-1">
      {!split && line(onOpen)}
      {split && !onShow && card}
      {split && onShow && (
        <>
          <div className="project-home-wide flex min-w-0 flex-1">{line(onShow)}</div>
          {/* In a narrow window the tree is a screen of its own, so the parts stay here. */}
          <div className="project-home-narrow min-w-0 flex-1">{card}</div>
        </>
      )}
      <AgentExchangeButton peerId={sessionId} onOpenLink={badge.onOpen} />
    </div>
  )
}
