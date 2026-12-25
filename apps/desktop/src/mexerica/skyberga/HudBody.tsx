import { AppWindow, MousePointerClick, TriangleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'

import { ApprovalCard } from './ApprovalCard'
import { sky } from './copy.ts'
import { ERROR_COPY } from './hud-copy.ts'
import { HudEvidence } from './HudEvidence'
import { HudNotice, HudSummary } from './HudNotice'
import { MODE_QUESTION } from './mode.ts'

import type { ApprovalCardHandle } from './ApprovalCard'
import type { CommandError, ExecutionMode, SessionSnapshot } from './bridge.ts'
import type { HudAction } from './hud-copy.ts'
import type { HudView } from './hud-view.ts'
import type { Ref } from 'react'

const QUESTION_ICONS = { background: AppWindow, act: MousePointerClick }

/**
 * Asked once per Mac, for each mode that acts, before it first turns on: what it does, and
 * how to stop it. A yes here is a yes to this mode only.
 */
function ModeConfirm({
  mode,
  onAccept,
  onCancel,
}: {
  mode: ExecutionMode
  onAccept: () => void
  onCancel: () => void
}) {
  const question = MODE_QUESTION[mode]
  const Icon = QUESTION_ICONS[mode]

  return (
    <div
      role="group"
      data-mode-question={mode}
      aria-label={sky(question.accept)}
      className="mx-3 mt-3 rounded-xl border border-line-control bg-surface-sunken p-3"
    >
      <p className="flex gap-2 text-[12px] leading-[17px] text-secondary">
        <Icon aria-hidden size={15} className="mt-0.5 shrink-0 text-status-attention" />
        {sky(question.text)}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" onClick={onAccept}>
          {sky(question.accept)}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {sky('Not now')}
        </Button>
      </div>
    </div>
  )
}

/** A command main refused while the session goes on: said once, with nothing pretended. */
function RefusedLine({ error }: { error: CommandError }) {
  const copy = ERROR_COPY[error]

  return (
    <p
      role="alert"
      className="mx-3 mt-3 flex gap-1.5 text-[12px] leading-[17px] text-status-danger"
    >
      <TriangleAlert aria-hidden size={14} className="mt-0.5 shrink-0" />
      <span>
        <strong className="font-bold">{sky(copy.title)}.</strong> {sky(copy.lines[0])}
      </span>
    </p>
  )
}

export type HudBodyProps = {
  snapshot: SessionSnapshot | null
  view: HudView
  /** A refused command to mention under a live session. */
  refused: CommandError | null
  resuming: boolean
  /** The mode that acts being asked about, when its first-time question is open. */
  confirmingMode: ExecutionMode | null
  focusShortcut?: string
  now: () => number
  approvalRef: Ref<ApprovalCardHandle>
  onApproval: (decision: 'approve' | 'deny', ticketId: string) => unknown
  onNoticeAction: (action: HudAction) => void
  onModeAnswer: (accepted: boolean) => void
}

/** What the state asks for, between the header and the composer. Often nothing. */
export function HudBody(props: HudBodyProps) {
  const { snapshot, view } = props
  // The card says it when its answer is refused, and that is not about a protected app.
  const onCard = snapshot?.state === 'awaiting_approval' && props.refused === 'policy_denied'

  return (
    <>
      {props.refused && !onCard && <RefusedLine error={props.refused} />}
      {snapshot?.state === 'awaiting_approval' && (
        <div className="mx-3 mt-3">
          <ApprovalCard
            key={snapshot.approval.ticketId}
            approval={snapshot.approval}
            target={snapshot.overlay}
            focusShortcut={props.focusShortcut}
            mode={snapshot.mode}
            now={props.now}
            handle={props.approvalRef}
            toldAbove={Boolean(props.refused) && !onCard}
            onDecide={(decision) => props.onApproval(decision, snapshot.approval.ticketId)}
          />
        </div>
      )}
      {view.notice && (
        <HudNotice notice={view.notice} resuming={props.resuming} onAction={props.onNoticeAction} />
      )}
      {view.summary && <HudSummary summary={view.summary} />}
      {view.evidence && <HudEvidence evidence={view.evidence} />}
      {view.hint && <p className="mx-3 mt-2.5 text-[12px] text-secondary">{view.hint}</p>}
      {props.confirmingMode && (
        <ModeConfirm
          mode={props.confirmingMode}
          onAccept={() => props.onModeAnswer(true)}
          onCancel={() => props.onModeAnswer(false)}
        />
      )}
    </>
  )
}
