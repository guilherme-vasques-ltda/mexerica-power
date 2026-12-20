import { createHash } from 'node:crypto'

import { toolError } from '@/lib/mcp/protocol'

import { prepareApprovalArguments } from './approval-arguments'
import { audienceKey } from './presentation'

import type { DisplayableArgument } from './approval-arguments'
import type { CatalogTarget } from './handoff'
import type { DiscoveryAudience } from './presentation'
import type { ToolResult } from '@/lib/mcp/protocol'

export type LiveCatalogCall = DiscoveryAudience & {
  ownerId: string
  target: CatalogTarget
  mode: string
  readRevision: string
  policyRevision: string
  fields?: ReadonlyMap<string, DisplayableArgument>
  protectedValues?: readonly string[]
  requiresHuman?: boolean
  externalRead?: boolean
}

type Card = {
  audience: DiscoveryAudience
  target: CatalogTarget
  server: string
  tool: string
  arguments: object
  binding: string
  requiresHuman: boolean
  externalRead: boolean
}

type Dispatch = {
  live(target: CatalogTarget): Promise<LiveCatalogCall | undefined>
  approve(card: Card, stillCurrent: () => Promise<boolean>): Promise<'allow' | 'reject' | undefined>
  send(live: LiveCatalogCall, body: string): Promise<ToolResult>
}

function sameTarget(left: CatalogTarget, right: CatalogTarget) {
  return (
    left.serverId === right.serverId &&
    left.server === right.server &&
    left.tool === right.tool &&
    left.connectionRevision === right.connectionRevision &&
    left.toolVersion === right.toolVersion
  )
}

function callBinding(live: LiveCatalogCall, body: string) {
  const { target } = live

  return createHash('sha256')
    .update(
      JSON.stringify([
        audienceKey(live),
        live.ownerId,
        target.serverId,
        target.server,
        target.tool,
        target.connectionRevision,
        target.toolVersion,
        live.mode,
        live.readRevision,
        live.policyRevision,
        live.requiresHuman ?? false,
        live.externalRead ?? false,
        body,
      ]),
    )
    .digest('hex')
}

export async function dispatchCatalogTool(
  target: CatalogTarget,
  args: Uint8Array,
  deps: Dispatch,
): Promise<ToolResult> {
  const failed = () => toolError('The tool did not run. Its approval or access is not current.')
  const initial = await deps.live(target)

  if (!initial || !sameTarget(initial.target, target)) return failed()
  const prepared = prepareApprovalArguments(args, initial.fields, initial.protectedValues)

  if (!prepared) return toolError('These arguments cannot be shown safely. The tool did not run.')
  const binding = callBinding(initial, prepared.body)
  const currentCall = async () => {
    const current = await deps.live(target)

    if (!current || !sameTarget(current.target, target)) return
    const checked = prepareApprovalArguments(args, current.fields, current.protectedValues)

    if (checked && callBinding(current, checked.body) === binding) return current
  }
  const decision = await deps.approve(
    {
      audience: {
        teamId: initial.teamId,
        sessionId: initial.sessionId,
        actorId: initial.actorId,
        turnId: initial.turnId,
        executionId: initial.executionId,
      },
      target,
      server: initial.target.server,
      tool: initial.target.tool,
      arguments: prepared.visible,
      binding,
      requiresHuman: initial.requiresHuman ?? false,
      externalRead: initial.externalRead ?? false,
    },
    async () => Boolean(await currentCall()),
  )

  if (decision !== 'allow') return failed()
  const current = await currentCall()

  return current ? deps.send(current, prepared.body) : failed()
}
