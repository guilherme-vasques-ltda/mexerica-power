// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isSupportReportCardPart } from '../../../../shared/mexerica/support'
import { UiBlockToolPart } from '../../../mexerica/chat-ui/UiBlockToolPart'
import { readDelegation } from '../../../mexerica/delegation-card/delegation'
import { DelegationToolPart } from '../../../mexerica/delegation-card/DelegationToolPart'
import { DeviceAppToolPart } from '../../../mexerica/device-apps/DeviceAppCard'
import { isDeviceAppCardPart } from '../../../mexerica/device-apps/model'
import { EntityList } from '../../../mexerica/entity-refs/EntityList'
import { todoToolRefs } from '../../../mexerica/entity-refs/todo-tool'
import { isImageCardPart } from '../../../mexerica/images/contract'
import { falBatchId } from '../../../mexerica/images/fal-batch'
import { FalBatchToolPart } from '../../../mexerica/images/FalBatchCard'
import { ImageOrderToolPart } from '../../../mexerica/images/ImageOrderCard'
import { DeliverableCard } from '../../../mexerica/projects-area/deliverables/DeliverableCard'
import { readDeliverableCard } from '../../../mexerica/projects-area/deliverables/deliverableToolResult'
import { StartedWork } from '../../../mexerica/projects-area/home/StartedWork'
import { ResearchSetupCard } from '../../../mexerica/research/ResearchSetupCard'
import { ResearchSourcesCard } from '../../../mexerica/research/ResearchSourcesCard'
import { readResearchSources, researchNotSetUp } from '../../../mexerica/research/sources'
import { readSpaceCard } from '../../../mexerica/specialists/space-card'
import { SpaceCard } from '../../../mexerica/specialists/SpaceCard'
import { SupportReportToolPart } from '../../../mexerica/support/SupportReportCard'
import { ArtifactToolPart } from '../artifacts/ArtifactCard'
import { PermissionGrantCard } from '../PermissionGrantCard'

import { extractProposalIdFromOutput } from './applyEvent'
import { DecisionToolPart } from './ConnectCard'
import { LazyTriggerCard } from './LazyTriggerCard'
import { isThreadBadgePart } from './threadBadges'
import { ChartToolPart } from './toolParts'
import { isDecisionCardPart } from './toolRuns'
import { isTriggerCardPart } from './triggerCards'

import type { OpenLink } from './LocalUrlChip'
import type { ToolPart } from './parts'
import type { ReactElement } from 'react'

export type CardContext = {
  teamId: string | undefined
  /** The chat the card is shown in. */
  sessionId: string | undefined
  onOpen: OpenLink | undefined
  now: number
  /** The viewer may answer questions, including through the server queue. */
  canReply: boolean
  /** Viewer may approve permission-grant proposals. */
  canApprove: boolean
}

/** Tool calls the transcript shows as a card of their own instead of a tool row. */
export function renderCardToolPart(
  part: ToolPart,
  key: string,
  { teamId, sessionId, onOpen, now, canReply, canApprove }: CardContext,
): ReactElement | null {
  const todoRefs = todoToolRefs(part)

  if (teamId && todoRefs.length > 0) return <EntityList key={key} teamId={teamId} refs={todoRefs} />
  if (isThreadBadgePart(part)) {
    return <StartedWork key={key} part={part} teamId={teamId} onOpen={onOpen} />
  }
  if (isTriggerCardPart(part)) {
    return (
      <LazyTriggerCard
        key={key}
        part={part}
        teamId={teamId}
        sessionId={sessionId}
        onOpen={onOpen}
      />
    )
  }
  if (part.toolName === 'render_chart') {
    return <ChartToolPart key={key} part={part} teamId={teamId} onOpen={onOpen} />
  }
  if (part.toolName === 'render_ui') return <UiBlockToolPart key={key} part={part} />
  if (part.toolName === 'render_artifact') {
    return <ArtifactToolPart key={key} part={part} now={now} teamId={teamId} onOpen={onOpen} />
  }
  if (isDeviceAppCardPart(part)) {
    const card = { teamId, sessionId, now, canReply }

    return <DeviceAppToolPart key={key} part={part} {...card} />
  }
  if (isSupportReportCardPart(part)) return <SupportReportToolPart key={key} part={part} />
  if (falBatchId(part)) return <FalBatchToolPart key={key} part={part} />
  if (isImageCardPart(part)) return <ImageOrderToolPart key={key} part={part} />
  const found = readResearchSources(part)

  if (found) return <ResearchSourcesCard key={key} found={found} now={now} />
  if (researchNotSetUp(part)) return <ResearchSetupCard key={key} />
  const handed = readDelegation(part)

  if (handed && teamId)
    return <DelegationToolPart key={key} handed={handed} teamId={teamId} onOpen={onOpen} />
  const space = readSpaceCard(part)

  if (space && teamId) return <SpaceCard key={key} teamId={teamId} device={space} />
  const deliverable = readDeliverableCard(part)

  if (deliverable && teamId) return <DeliverableCard key={key} teamId={teamId} {...deliverable} />
  if (isDecisionCardPart(part)) {
    return <DecisionToolPart key={key} part={part} now={now} teamId={teamId} canReply={canReply} />
  }
  if (part.toolName === 'propose_permission_grant') {
    const proposalId = extractProposalIdFromOutput(part.output)

    // No proposalId yet (still streaming) or the tool errored: the generic tool view.
    if (proposalId) {
      return (
        <PermissionGrantCard
          key={key}
          proposalId={proposalId}
          teamId={teamId}
          canApprove={canApprove}
          toolCallId={part.toolCallId}
        />
      )
    }
  }

  return null
}
