import { TriangleAlert } from 'lucide-react'

import { ApprovalCard } from './ApprovalCard'
import { sky } from './copy.ts'
import { ERROR_COPY } from './hud-copy.ts'
import { HudEvidence } from './HudEvidence'
import { HudNotice, HudSummary } from './HudNotice'

import type { ApprovalCardHandle } from './ApprovalCard'
import type { CommandError, SessionSnapshot } from './bridge.ts'
import type { HudAction } from './hud-copy.ts'
import type { HudView } from './hud-view.ts'
import type { Ref } from 'react'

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
  focusShortcut?: string
  now: () => number
  approvalRef: Ref<ApprovalCardHandle>
  onApproval: (decision: 'approve' | 'deny', ticketId: string) => unknown
  onNoticeAction: (action: HudAction) => void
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
    </>
  )
}
