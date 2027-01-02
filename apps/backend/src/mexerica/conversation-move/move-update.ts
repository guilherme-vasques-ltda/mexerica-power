// Mexerica (MEP-2769): what a runtime move writes, and what undoing it gives back.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'

const unavailable = () =>
  new AppError(409, 'runtime_undo_unavailable', 'This move can no longer be undone.')

/** The last move, when it is the one that brought the conversation here from `targetId`. */
export function undoableMove(conversation: AgentConversation, targetId: string) {
  const move = conversation.runtimeMigration

  if (
    !move?.previous ||
    move.toRuntimeId !== conversation.runtimeId ||
    move.fromRuntimeId !== targetId
  )
    throw unavailable()

  return move.previous
}

export function runtimeMoveUpdate(input: {
  latest: AgentConversation | null
  conversation: AgentConversation
  target: { id: string; label: string; provider: NonNullable<AgentConversation['agentRuntime']> }
  userId: string
  provider: NonNullable<AgentConversation['agentRuntime']>
  saved?: RuntimeDefaults
  pick?: RuntimeDefaults
  workspace?: NonNullable<AgentConversation['workspace']>
  undo?: boolean
}) {
  const { latest, conversation, target, userId, provider, saved } = input
  const targetId = target.id
  const sourceUrl = conversation.claudeCodePreview?.runtimeUrl
  const restored = input.undo && latest ? undoableMove(latest, targetId) : undefined
  const pick = restored ? restored.pick : input.pick
  const from = parseLocalRuntimeId(conversation.runtimeId ?? '')
  const to = parseLocalRuntimeId(targetId)
  // Every agent on one computer works in the same home, so a move between them leaves none.
  const sameComputer =
    from !== undefined && from.userId === to?.userId && from.deviceId === to.deviceId
  // The folder it works in is there too. A person's move names it; a fallback or a Bot does not.
  const placed = latest?.workspace
  const workspace = restored
    ? restored.workspace
    : (input.workspace ??
      (sameComputer && placed && placed.runtimeId === conversation.runtimeId
        ? { ...placed, runtimeId: targetId }
        : undefined))
  const epoch = latest?.sessionHomeEpoch ?? 0
  // A new home is never one a move left, even after an undo went back to an older one.
  const nextEpoch = restored
    ? (restored.sessionHomeEpoch ?? 0)
    : Math.max(epoch, ...(latest?.archiveHomePendingEpochs ?? []).map((home) => home.epoch)) + 1

  // The destination starts a new home generation (an undo goes back to the one it had); the one
  // left behind stays queued on its runtime until the conversation is archived.
  const step = sameComputer ? 0 : nextEpoch - epoch
  const clearEpoch = restored !== undefined && restored.sessionHomeEpoch === undefined
  const addToSet = {
    ...(sourceUrl ? { previousRuntimeUrls: sourceUrl } : {}),
    ...(sameComputer
      ? {}
      : {
          archiveHomePendingEpochs: {
            epoch,
            runtimeId: conversation.runtimeId ?? null,
            provider,
          },
        }),
  }

  return {
    update: {
      $set: {
        ...(pick ? { initialSessionConfig: pick } : {}),
        ...(workspace ? { workspace } : {}),
        runtimeId: targetId,
        runtimeLabel: target.label,
        agentRuntime: target.provider,
        runtimeMigration: {
          fromRuntimeId: conversation.runtimeId,
          toRuntimeId: targetId,
          movedAt: new Date(),
          movedBy: userId,
          previous: {
            ...(latest?.sessionHomeEpoch === undefined
              ? {}
              : { sessionHomeEpoch: latest.sessionHomeEpoch }),
            ...(placed ? { workspace: placed } : {}),
            ...(saved ? { pick: saved } : {}),
          },
        },
      },
      ...(Object.keys(addToSet).length > 0 ? { $addToSet: addToSet } : {}),
      ...(step && !clearEpoch ? { $inc: { sessionHomeEpoch: step } } : {}),
      // A move leaves the conversation exactly where a brand-new one starts:
      // no session anywhere. It used to mint `openabSessionId: randomUUID()`
      // with forceNew, but that id is not in the runtime's namespace, and
      // every path that reads the attachment before the next prompt handed it
      // to the runtime and got "Invalid sessionId" — a 500 on /agent/chat and
      // on model-config. Clearing it means the first prompt creates the
      // session. Same-provider choices seed that session; another provider
      // starts from its own choices instead of inheriting incompatible ids.
      $unset: {
        runtimeOperation: '' as const,
        claudeCodePreviewContext: '' as const,
        claudeCodePreview: '' as const,
        forgottenFailure: '' as const,
        pendingUnsignedSteers: '' as const,
        ...(pick ? {} : { initialSessionConfig: '' as const }),
        ...(restored && !workspace ? { workspace: '' as const } : {}),
        ...(clearEpoch && !sameComputer ? { sessionHomeEpoch: '' as const } : {}),
      },
    },
    /** The home an undo goes back to: live again, so no longer waiting to be reclaimed. */
    revived: restored && !sameComputer ? { epoch: nextEpoch, runtimeId: targetId } : undefined,
  }
}
