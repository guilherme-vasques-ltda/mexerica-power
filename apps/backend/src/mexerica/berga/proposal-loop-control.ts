import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getLoop, pauseLoop, removeLoop, resumeLoop } from '@/mexerica/loops/service'

import { berga } from './hooks'
import { loopSummary, loopTargetDigest } from './proposal-store'

import type { LoopControlOperation, Scope } from './proposal-store'
import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'
import type { Loop } from '@/mexerica/loops/store'

export const proposedLoopAction = z
  .object({
    label: z.string().max(200).optional(),
    loopId: z.string().trim().min(1).max(40),
    operation: z.enum(['pause', 'resume', 'cancel']),
  })
  .strict()

type ToolInput = {
  actor: Parameters<ReturnType<typeof berga>['proposeBergaLoopControl']>[0]
  turnKey: string
}

/** Splits pending proposals so legacy clients reading `proposals` never see `loop_control`. */
export function partitionTowerProposals<T extends { kind: string }>(items: readonly T[]) {
  return {
    proposals: items.filter((entry) => entry.kind !== 'loop_control'),
    loopProposals: items.filter((entry) => entry.kind === 'loop_control'),
  }
}

/** Registers Berga's loop-control proposal tool using the coordinator tool wrapper. */
export function loopActionTools(
  wrap: <T extends z.ZodType>(
    name: string,
    description: string,
    schema: T,
    run: (input: ToolInput, data: z.output<T>) => Promise<unknown>,
  ) => PreviewToolModule,
): PreviewToolModule[] {
  return [
    wrap(
      'berga_propose_loop_action',
      'Propose pausing, resuming, or cancelling one of the owner’s scheduled checks (Loops). Always requires confirmation and refuses if the check changed since proposal creation.',
      proposedLoopAction,
      ({ actor, turnKey }, input) => berga().proposeBergaLoopControl(actor, turnKey, input),
    ),
  ]
}

function assertLoopUnprotected(loop: Pick<Loop, 'sessionId' | 'requestedBy'>): void {
  if (loop.sessionId.startsWith('system:') || loop.requestedBy.startsWith('system:')) {
    throw new AppError(409, 'berga_loop_protected', 'Protected system checks cannot be changed.')
  }
}

/** Builds a locked `loop_control` proposal action pinned to the loop's current digest. */
export async function buildLoopControlAction(
  scope: Scope,
  input: { operation: LoopControlOperation; loopId: string },
) {
  const loop = await getLoop(scope, input.loopId)

  assertLoopUnprotected(loop)

  return {
    kind: 'loop_control' as const,
    operation: input.operation,
    loopId: loop._id.toHexString(),
    targetDigest: loopTargetDigest(loop),
    summary: loopSummary(loop),
  }
}

const targetChangedError = () =>
  new AppError(
    409,
    'berga_target_changed',
    'This scheduled check changed after the proposal was created. Review the current state and ask for a new proposal.',
  )

/** Applies a confirmed `loop_control` action only if the loop still matches `targetDigest`. */
export async function fulfillLoopControl(
  scope: Scope,
  action: { operation: LoopControlOperation; loopId: string; targetDigest: string },
): Promise<void> {
  const current = await getLoop(scope, action.loopId)

  assertLoopUnprotected(current)
  if (loopTargetDigest(current) !== action.targetDigest) {
    throw targetChangedError()
  }
  const now = new Date()

  try {
    if (action.operation === 'pause') {
      await pauseLoop(scope, action.loopId, now, current.updatedAt)
    } else if (action.operation === 'resume') {
      await resumeLoop(scope, action.loopId, now, current.updatedAt)
    } else {
      await removeLoop(scope, action.loopId, now, current.updatedAt)
    }
  } catch (error) {
    if (error instanceof AppError && error.code === 'loop_conflict') {
      throw targetChangedError()
    }
    throw error
  }
}
