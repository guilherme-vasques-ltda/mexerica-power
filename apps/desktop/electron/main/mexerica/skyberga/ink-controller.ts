// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Coordinates contract 1.5 screen annotations ("ink") in main: validates requests, checks session,
// flags, protected surfaces and screen-lock state, converts frame coordinates to screen points,
// tracks annotation budgets and notifies the model when the user clears annotations.
import {
  checkInkBudget,
  formatInkClearedForModel,
  formatInkForModel,
  supportsContractVersion,
  validateInkRequest,
} from '../../../../../../packages/skyberga/src/v1.5.ts'

import { resolveInkOp, targetRectOf } from './ink-geometry.ts'

import type {
  InkBudgetState,
  InkErrorCode,
  InkVerb,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { InkOverlayOp, InkScreenRect, InkTargetResolver } from './ink-geometry.ts'

export { targetRectOf }
export type { InkOverlayOp, InkScreenRect, InkTargetResolver }

export type InkOverlayPort = {
  ink: (
    ops: readonly InkOverlayOp[],
    displayId?: string,
  ) => Promise<{ ok: boolean; drawnIds: string[]; erased: number; cleared: number }>
  clearInk: (reason: 'user' | 'stop' | 'session') => Promise<{ cleared: number }>
}

export type InkSurfaceFacts = {
  enabled: boolean
  paused: boolean
  screenLocked: boolean
  protectedApp: boolean
  ownHud: boolean
  activeGrant: SkybergaGrant | null
  windowBounds: InkScreenRect | null
  displayId?: string
  negotiatedVersion?: string
  resolveTarget?: InkTargetResolver
}

export type InkSubmitResult =
  | {
      ok: true
      drawnIds: string[]
      verbs: InkVerb[]
      erased: number
      cleared: number
      modelMessage: string
    }
  | {
      ok: false
      error: InkErrorCode | 'computer_screen_locked' | 'policy_denied'
      modelMessage: string
    }

export function createInkController(options: {
  overlay: InkOverlayPort
  facts: () => InkSurfaceFacts
  onUserClear?: (event: { cleared: number; modelMessage: string }) => void
}) {
  let budget: InkBudgetState = { keepCount: 0, visibleCount: 0 }
  let seq = 0
  let generation = 0
  const nextId = (explicit?: string) => explicit ?? `ink-${++seq}`

  return {
    budget: () => ({ ...budget }),
    async submit(rawRequest: unknown, grant: SkybergaGrant | null): Promise<InkSubmitResult> {
      const surface = options.facts()

      if (!surface.enabled) {
        return {
          ok: false,
          error: 'ink_unavailable',
          modelMessage: 'Screen annotations are turned off.',
        }
      }
      if (surface.negotiatedVersion && !supportsContractVersion(surface.negotiatedVersion, '1.5')) {
        return {
          ok: false,
          error: 'ink_unavailable',
          modelMessage: 'Peer contract does not support ink (1.5).',
        }
      }
      if (surface.screenLocked) {
        return { ok: false, error: 'computer_screen_locked', modelMessage: 'Screen is locked.' }
      }
      if (surface.paused) {
        return {
          ok: false,
          error: 'ink_paused',
          modelMessage: 'Annotations are paused in this session.',
        }
      }
      if (
        !grant ||
        grant.sessionId !== surface.activeGrant?.sessionId ||
        grant.generation !== surface.activeGrant.generation ||
        grant.userId !== surface.activeGrant.userId ||
        grant.deviceId !== surface.activeGrant.deviceId ||
        grant.conversationId !== surface.activeGrant.conversationId
      ) {
        return { ok: false, error: 'policy_denied', modelMessage: 'Active session grant required.' }
      }
      if (surface.protectedApp || surface.ownHud) {
        return {
          ok: false,
          error: 'ink_target_not_allowed',
          modelMessage: 'Cannot draw over a protected app or Skyberga HUD.',
        }
      }

      const validated = validateInkRequest(rawRequest)

      if (!validated.ok) {
        return { ok: false, error: validated.error, modelMessage: validated.detail }
      }

      const budgetCheck = checkInkBudget(budget, validated.request.ops)

      if (!budgetCheck.ok) {
        return {
          ok: false,
          error: 'ink_budget',
          modelMessage: 'Too many active annotations; clear first and retry.',
        }
      }

      const wireOps: InkOverlayOp[] = []

      for (const op of validated.request.ops) {
        const mapped = resolveInkOp(
          op,
          nextId,
          validated.request.frameSize,
          surface.windowBounds,
          surface.resolveTarget,
        )

        if (!mapped.ok) {
          return {
            ok: false,
            error: mapped.error,
            modelMessage: 'Could not resolve target or geometry for annotation.',
          }
        }
        wireOps.push(mapped.wire)
      }

      const turnGen = generation
      const ack = await options.overlay.ink(wireOps, surface.displayId)

      if (turnGen !== generation || !ack.ok) {
        return {
          ok: false,
          error: 'ink_unavailable',
          modelMessage: 'Overlay did not confirm ink render.',
        }
      }

      budget = budgetCheck.next
      const verbs = validated.request.ops.map((op) => op.op)

      return {
        ok: true,
        drawnIds: ack.drawnIds,
        verbs,
        erased: ack.erased,
        cleared: ack.cleared,
        modelMessage: formatInkForModel({
          drawnIds: ack.drawnIds,
          verbs,
          erased: ack.erased,
          cleared: ack.cleared,
        }),
      }
    },
    async clear(reason: 'user' | 'stop' | 'session' = 'user') {
      generation += 1
      const res = await options.overlay.clearInk(reason)

      budget = { keepCount: 0, visibleCount: 0 }
      const modelMessage = formatInkClearedForModel(res.cleared)

      if (reason === 'user') {
        options.onUserClear?.({ cleared: res.cleared, modelMessage })
      }

      return { cleared: res.cleared, modelMessage }
    },
  }
}
