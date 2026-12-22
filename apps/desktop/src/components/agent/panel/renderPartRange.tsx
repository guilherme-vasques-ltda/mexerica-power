// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isValidElement } from 'react'

import { t } from '../../../i18n'
import { withDeniedStopNotice } from '../../../mexerica/denied-stop/DeniedStopNotice'
import { OutsideSignalsNotice } from '../../../mexerica/outside-signals/OutsideSignalsNotice'
import { withSticker } from '../../../mexerica/reactions/withSticker'

import { CollapsedWorkView } from './partChrome'
import { getToolLabel } from './toolPartUtils'
import { segmentParts } from './toolRuns'
import { ToolRunView } from './ToolRunView'

import type { Part, ToolPart } from './parts'
import type { ToolRunItem } from './ToolRunView'
import type { ReactNode } from 'react'

export type RenderPartOptions = {
  /** A tool call that is the only one in its run opens straight to its details. */
  initiallyOpen?: boolean
}
type RenderPart = (part: Part, index: number, options?: RenderPartOptions) => ReactNode

function renderToolRun(
  parts: Part[],
  indices: number[],
  renderPart: RenderPart,
  now: number,
): ReactNode {
  const toolParts = indices
    .map((index) => parts[index])
    .filter((part): part is ToolPart => part.type === 'tool')
  const first = toolParts[0]

  // Finished historical calls start closed even when they are the only call
  // in a run. Auto-opening them eagerly builds and formats their full output;
  // one log-heavy call can be over a megabyte. Live calls still open so their
  // progress remains visible.
  const single =
    toolParts.length === 1 && first.state !== 'output-available' && first.state !== 'output-error'
  const items: ToolRunItem[] = indices.map((index) => ({
    index,
    node: renderPart(parts[index], index, { initiallyOpen: single }),
  }))

  return (
    <ToolRunView key={`toolrun:${first.toolCallId}`} parts={toolParts} now={now} items={items} />
  )
}

export function renderPartRange(
  parts: Part[],
  from: number,
  to: number,
  renderPart: RenderPart,
  now: number,
): ReactNode[] {
  return segmentParts(parts, from, to).map((segment) =>
    segment.kind === 'part'
      ? withSticker(parts, segment.index, (part) => renderPart(part, segment.index))
      : renderToolRun(parts, segment.indices, renderPart, now),
  )
}

/** Filter before grouping so excluded calls cannot leave empty tool run headers. */
export function renderSelectedParts(
  parts: Part[],
  indices: number[],
  renderPart: RenderPart,
  now: number,
): ReactNode[] {
  return renderPartRange(
    indices.map((index) => parts[index]),
    0,
    indices.length,
    (part, index, options) => renderPart(part, indices[index], options),
    now,
  )
}

const supersededApprovalMessage =
  'Not run: a new message cancelled the pending approval. Ask again if you still want it.'

/** Where the activity that contains a call ends, so a notice about it can come right after. */
function afterActivityOf(body: ReactNode[], toolCallId: string): number {
  return (
    body.findIndex((node) => {
      if (!isValidElement<{ parts?: ToolPart[]; toolCallIds?: string[] }>(node)) return false
      if (node.type === ToolRunView)
        return node.props.parts?.some((tool) => tool.toolCallId === toolCallId) === true

      return (
        node.type === CollapsedWorkView && node.props.toolCallIds?.includes(toolCallId) === true
      )
    }) + 1
  )
}

/** Mexerica: what the Bot read may carry an order (mexerica/outside-signals). */
function withOutsideSignals(body: ReactNode[], parts: readonly Part[]): ReactNode[] {
  const flagged = parts.filter(
    (part): part is ToolPart => part.type === 'tool' && part.outsideSignals !== undefined,
  )

  if (flagged.length === 0) return body
  const after = afterActivityOf(body, flagged[0].toolCallId)

  return [
    ...body.slice(0, after),
    <OutsideSignalsNotice key="outside-signals" parts={flagged} />,
    ...body.slice(after),
  ]
}

/** Keep the cancelled approval's outcome directly after the activity that contains it. */
export function withApprovalNotice(
  shown: ReactNode[],
  parts: readonly Part[],
  streaming = false,
): ReactNode[] {
  // Mexerica: a turn that ended silent on a refused tool says so (mexerica/denied-stop).
  const body = withDeniedStopNotice(withOutsideSignals(shown, parts), parts, streaming)
  const part = parts.find(
    (candidate): candidate is ToolPart =>
      candidate.type === 'tool' && candidate.errorText === supersededApprovalMessage,
  )

  if (!part) return body
  const action = getToolLabel(part).trim()
  const after = afterActivityOf(body, part.toolCallId)
  const notice = (
    <p key="superseded-approval" role="status" className="text-[12.5px] leading-5 text-secondary">
      {action
        ? t(
            'Not run: a new message cancelled the approval for "{action}". Ask again if you still want it.',
            { action },
          )
        : t(
            'Not run: a new message cancelled the pending approval. Ask again if you still want it.',
          )}
    </p>
  )

  return [...body.slice(0, after), notice, ...body.slice(after)]
}
