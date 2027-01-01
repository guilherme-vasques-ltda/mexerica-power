import { isSupportReportCardPart } from '../../../shared/mexerica/support.ts'
import { failedOutput } from '../../components/agent/panel/activity.ts'
import { parseSecretRequest } from '../../components/agent/panel/connectCardModel.ts'
import { isThreadBadgePart } from '../../components/agent/panel/threadBadges.ts'
import { INTERRUPTED_TOOL_MESSAGE } from '../../components/agent/panel/toolInterruption.ts'
import {
  CARD_TOOL_NAMES,
  isDecisionCardPart,
  isInvisiblePart,
  isPlainToolPart,
} from '../../components/agent/panel/toolRuns.ts'
import { isTriggerCardPart } from '../../components/agent/panel/triggerCards.ts'
import { isPlanProposalToolName } from '../../components/agent/planReference.ts'
import { isActedPart } from '../act-alone/acted.ts'
import { isDelegationCardPart } from '../delegation-card/delegation.ts'
import { isDeviceAppCardPart } from '../device-apps/model.ts'
import { todoToolRefs } from '../entity-refs/todo-tool.ts'
import { isImageCardPart } from '../images/contract.ts'
import { isDeliverableCardPart } from '../projects-area/deliverables/deliverableToolResult.ts'
import { isResearchCardPart } from '../research/sources.ts'
import { isUsedSavedAnswerPart } from '../saved-answers/used.ts'
import { isSpaceCardPart } from '../specialists/space-card.ts'

import type { Part, ToolPart } from '../../components/agent/panel/parts.ts'
import type { ActivityDetailLevel } from './preference.ts'

export type ActivityDetailFilter = {
  visible: number[]
  hidden: number[]
}

const UI_FENCE = /```mexerica-ui(?:\s|$)/i
const CALLOUT_MARKER = /^[ \t]*>[ \t]*\[!(?:note|tip|important|warning|caution)\]/im

/** A text part that draws a catalog block or a callout stays visible at every level. */
export function hasRichTextBlock(text: string): boolean {
  return UI_FENCE.test(text) || CALLOUT_MARKER.test(text)
}

function isVaultCardPart(part: Part): part is ToolPart {
  return part.type === 'tool' && parseSecretRequest(part.input) !== null
}

function isApprovalPart(part: ToolPart): boolean {
  if (part.state === 'approval-requested') return true

  return part.authorization?.decision === 'require_auth' && !part.authorization.resolved
}

function isRealFailedTool(part: ToolPart): boolean {
  if (part.state === 'output-error') return part.errorText !== INTERRUPTED_TOOL_MESSAGE
  if (part.state === 'output-available') return failedOutput(part.output)

  return false
}

function isRichCardPart(part: ToolPart): boolean {
  if (part.needsFullAccess) return true
  if (CARD_TOOL_NAMES.has(part.toolName) || isPlanProposalToolName(part.toolName)) return true
  if (isDecisionCardPart(part) || isVaultCardPart(part)) return true
  if (isThreadBadgePart(part) || isTriggerCardPart(part)) return true
  if (isSupportReportCardPart(part) || isResearchCardPart(part)) return true
  if (isImageCardPart(part) || isSpaceCardPart(part) || isDeliverableCardPart(part)) return true
  if (todoToolRefs(part).length > 0 || isActedPart(part) || isDelegationCardPart(part)) return true
  if (isUsedSavedAnswerPart(part)) return true

  return isDeviceAppCardPart(part)
}

export function isAlwaysVisiblePart(part: Part): boolean {
  if (part.type === 'turn-interrupted') return true
  if (part.type === 'memory-ingest' || part.type === 'memory-provenance') return true
  if (part.type === 'data-steering') return true
  if (part.type === 'data-sticker') return true
  if (part.type === 'local-file' || part.type === 'image' || part.type === 'transfer-upload') {
    return true
  }
  if (part.type === 'text') return hasRichTextBlock(part.text)
  if (part.type !== 'tool') return false

  return (
    isApprovalPart(part) ||
    isDecisionCardPart(part) ||
    isVaultCardPart(part) ||
    isRichCardPart(part) ||
    isRealFailedTool(part)
  )
}

function isInProgressTool(part: ToolPart): boolean {
  return (
    part.state === 'input-streaming' ||
    part.state === 'input-available' ||
    part.state === 'approval-requested' ||
    part.state === 'approval-responded'
  )
}

function isSuccessfulPlainTool(part: Part): boolean {
  if (!isPlainToolPart(part)) return false
  if (part.state !== 'output-available') return false
  if (failedOutput(part.output)) return false

  return !(part.authorization?.decision === 'require_auth' && !part.authorization.resolved)
}

function showForLevel(
  part: Part,
  level: ActivityDetailLevel,
  streaming: boolean,
  isFinalText: boolean,
): boolean {
  if (level === 'everything') return true
  if (isInvisiblePart(part)) return true
  if (isAlwaysVisiblePart(part)) return true
  if (level === 'hide-technical' || level === 'zen') {
    if (streaming) return false
    if (part.type === 'text') {
      if (level === 'hide-technical') return true
      if (part.phase === 'final_answer') return true

      return isFinalText && part.phase !== 'commentary'
    }

    return false
  }
  // hide-successful: keep running and failed steps, prose and cards; hide finished routine work.
  if (part.type === 'reasoning') return false
  if (part.type === 'tool') return !isSuccessfulPlainTool(part) || isInProgressTool(part)
  if (part.type === 'text') return true

  return true
}

/**
 * Splits a message's parts into the indices a detail level shows and the ones it hides.
 * With a find query active the caller can show everything temporarily.
 */
export function filterPartsForDetail(
  parts: readonly Part[],
  level: ActivityDetailLevel,
  { streaming }: { streaming: boolean },
): ActivityDetailFilter {
  const visible: number[] = []
  const hidden: number[] = []
  const finalText = parts.findLastIndex((part) => part.type === 'text' && part.text.trim() !== '')

  parts.forEach((part, index) => {
    if (showForLevel(part, level, streaming, index === finalText)) visible.push(index)
    else hidden.push(index)
  })

  return { visible, hidden }
}
