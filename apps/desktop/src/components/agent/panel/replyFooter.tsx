// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { PlannedLine } from '../../../mexerica/bot-plan/PlannedLine'
import { endedTurnPlan, liveTurnPlan, turnMessagesEndingAt } from '../../../mexerica/bot-plan/read'
import { ChangesCard } from '../../../mexerica/chat/checkpoints'
import { ProofLine } from '../../../mexerica/run-proof/ProofLine'
import { WorkOutcome } from '../../../mexerica/work-outcome/WorkOutcome'

import { DownloadGroups } from './DownloadGroups'
import { TurnLinkChips } from './TurnLinkChips'

import type { FileTransferGroup } from '../../../types'
import type { OpenLink } from './LocalUrlChip'
import type { Message, Tab } from './model'

/** Under an answer: its work, receipt, checklist, and authorized result controls. */
export function ReplyFooter({
  tab,
  message,
  all,
  live,
  outcome,
  downloadGroups,
  teamId,
  onOpen,
}: {
  tab: Tab
  message: Message
  all: readonly Message[]
  live: boolean
  outcome?: boolean
  downloadGroups?: FileTransferGroup[]
  teamId?: string
  onOpen?: OpenLink
}) {
  const plan = live ? null : endedTurnPlan(all, message.id)
  const legacy = (
    <>
      <ChangesCard tab={tab} message={message} />
      {!live && <ProofLine tab={tab} message={message} />}
      {plan && (
        <div className="mt-2">
          <PlannedLine {...plan} />
        </div>
      )}
    </>
  )

  if (!outcome) return legacy
  const turn = turnMessagesEndingAt(all, message.id)
  const results = (
    <>
      {teamId && downloadGroups && <DownloadGroups teamId={teamId} groups={downloadGroups} />}
      {!live && turn.length > 0 && (
        <TurnLinkChips parts={turn.flatMap(({ parts }) => parts)} teamId={teamId} onOpen={onOpen} />
      )}
    </>
  )

  if (turn.length === 0)
    return (
      <>
        {results}
        {legacy}
      </>
    )

  return (
    <WorkOutcome
      key={message.id}
      tab={tab}
      message={message}
      turn={turn}
      plan={live ? liveTurnPlan(all) : plan}
      groups={downloadGroups}
      live={live}
      results={results}
      fallback={legacy}
    />
  )
}
