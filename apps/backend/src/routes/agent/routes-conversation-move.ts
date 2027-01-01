// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { moveSelection } from './conversation-move-selection'
import { buildConversationOwnerMap } from './conversation-view'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AgentConversation } from '@/lib/agent/db'
import type { Context } from 'hono'

import { getReadableConversation } from '@/lib/agent/db'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { computerUseGap } from '@/lib/agent/devices/conversation-computer'
import { addTeamUse } from '@/lib/agent/devices/device-grants'
import { moveConversationRuntime } from '@/lib/claude-code-preview/conversation-runtime-move'
import { assertRuntimeFileImportSupported } from '@/lib/claude-code-preview/runtime-file-import-capability'
import { AppError } from '@/lib/errors'
import { requestClient } from '@/lib/request-origin'
import {
  abandonConversationFileMove,
  beginConversationFileImport,
  conversationFileMoveView,
  kickConversationFileImport,
  latestConversationFileMove,
  previewConversationFiles,
  previewFilesDestination,
  retryConversationFileMove,
  sourceSupportsConversationFiles,
  stageConversationMoveFiles,
} from '@/mexerica/conversation-move/carry-files'
import { moveDestination, movedWorkspace } from '@/mexerica/conversation-move/destination'
import {
  carryProjectChanges,
  previewProjectChanges,
} from '@/mexerica/conversation-move/project-changes'
import { moveServices } from '@/mexerica/conversation-move/services-read'
import { unsentChanges } from '@/mexerica/conversation-move/unsent'
import { fromSignedInApp } from '@/mexerica/owner-typed'

/** The conversation, for its owner: only they move it. */
async function ownedConversation(c: Context, teamIdCandidate?: string) {
  const userId = c.get('userId') as string
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamIdCandidate))
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')

  return { conversation, userId }
}

function assertMoveOwner(conversation: AgentConversation, userId: string) {
  if (conversation.userId !== userId)
    throw new AppError(403, 'conversation_read_only', 'Only the conversation owner can move it.')
}

/** Participants who would lose reply on `runtimeId`: they cannot use its computer. */
function participantsLosingReply(
  conversation: AgentConversation,
  userId: string,
  runtimeId: string,
) {
  const people = conversationParticipantIds(conversation).filter((id) => id !== conversation.userId)

  return computerUseGap({ ...conversation, runtimeId }, userId, people)
}

// Before a move: who would lose reply on the target, and whether the mover can
// give them use of its computer instead, so the app can ask first.
agent.get('/conversations/:sessionId/runtime-move', async (c) => {
  const runtimeId = z.string().min(1).max(200).parse(c.req.query('runtimeId'))
  const { conversation, userId } = await ownedConversation(c)
  // Mexerica (MEP-1018): only the owner, with use of the destination, sees the preview; then that
  // machine's RAM and whether the project folder exists there.
  const destination = await moveDestination(conversation, runtimeId, userId)
  // Read only after the destination was authorized above, alongside what follows.
  const leftUnsent = unsentChanges(conversation, runtimeId, userId)
  // Mexerica (MEP-2644): read only after the destination was authorized above.
  const services = fromSignedInApp(c)
    ? await moveServices(
        conversation,
        runtimeId,
        moveSelection({
          teamId: conversation.teamId ?? '',
          userId,
          sessionId: conversation.sessionId,
        }),
      )
    : undefined
  const gap = await participantsLosingReply(conversation, userId, runtimeId)
  const names = await buildConversationOwnerMap(conversation.teamId, gap?.needing ?? [])
  // Mexerica (MEP-1353): only a projectless conversation with a source that can build the
  // manifest advertises its own files; the key's presence is the carryFiles capability.
  let carried: { files: unknown; filesDestination: 'ok' | 'unsupported' } | undefined

  if (
    !conversation.mexericaProjectId &&
    conversation.teamId &&
    conversation.runtimeId &&
    (await sourceSupportsConversationFiles(conversation.teamId, userId, conversation.runtimeId))
  ) {
    const [files, filesDestination] = await Promise.all([
      previewConversationFiles(
        conversation.teamId,
        userId,
        conversation.runtimeId,
        conversation.sessionId,
      ),
      previewFilesDestination(conversation.teamId, userId, runtimeId),
    ])

    carried = { files, filesDestination }
  }

  const unsent = await leftUnsent
  const projectChanges =
    fromSignedInApp(c) && conversation.userId === userId
      ? await previewProjectChanges(conversation, userId)
      : undefined

  return c.json({
    // This server can move a conversation without stopping its response (`whenIdle`).
    waitsForTurn: true,
    ...(unsent ? { unsent } : {}),
    ...(projectChanges ? { projectChanges } : {}),
    computer: gap?.computer ? { deviceId: gap.computer.deviceId, label: gap.computer.label } : null,
    losing: (gap?.needing ?? []).map((id) => ({ id, name: names.get(id)?.name ?? 'Unknown user' })),
    canGrant: gap?.canGrant ?? false,
    ...destination,
    ...(carried ?? {}),
    ...(services ? { services } : {}),
  })
})

// `grantComputerUse` gives those participants use of the target computer once
// the move lands. Without it (or from a release that predates it) they keep
// reading only, as the move dialog says.
agent.post('/conversations/:sessionId/runtime', async (c) => {
  const body = z
    .object({
      runtimeId: z.string().min(1).max(200),
      // Sent by older Desktop builds. Only the history moves, whatever it says.
      mode: z.enum(['history', 'workspace']).optional(),
      teamId: z.string().optional(),
      grantComputerUse: z.boolean().optional(),
      carryFiles: z.boolean().optional(),
      projectChanges: z
        .array(
          z
            .object({
              path: z.string().min(1).max(4096),
              status: z.enum(['added', 'modified', 'deleted', 'renamed']),
              size: z.number().int().nonnegative(),
              sha256: z
                .string()
                .regex(/^[0-9a-f]{64}$/)
                .optional(),
            })
            .strict(),
        )
        .max(300)
        .optional(),
      // Waits for the response in progress instead of stopping it: busy refuses the move.
      whenIdle: z.boolean().optional(),
      // Undoes the last move: `runtimeId` is where it came from.
      undo: z.boolean().optional(),
    })
    .strict()
    .parse(await c.req.json())

  // As on /agent/devices: only the person gives someone use of their computer.
  if (body.grantComputerUse && (c.get('agentRun') || c.get('cliToken')?.kind === 'agent'))
    throw new AppError(
      403,
      'cli_token_forbidden',
      'A bot or job cannot give teammates use of a computer.',
    )
  const { conversation, userId } = await ownedConversation(c, body.teamId)

  if (body.projectChanges?.length) {
    assertMoveOwner(conversation, userId)
    if (!fromSignedInApp(c))
      throw new AppError(403, 'forbidden', 'Choose project files in the app.')
    if (body.undo || body.carryFiles || !conversation.mexericaProjectId)
      throw new AppError(409, 'file_changed', 'Review the project and choose files again.')
  }
  const gap = body.grantComputerUse
    ? await participantsLosingReply(conversation, userId, body.runtimeId)
    : undefined

  if (gap && (!gap.computer || !gap.canGrant))
    throw new AppError(
      403,
      'computer_manage_required',
      'Only the owner or a manager of that computer can give teammates use of it.',
      { userIds: gap.needing },
    )
  // Mexerica (MEP-1018): the project folder goes along where the destination has it.
  // An undo gives back the folder it had, so the destination is not asked.
  const workspace = body.undo
    ? undefined
    : await movedWorkspace(conversation, body.runtimeId, userId)
  // Mexerica (MEP-1353): a projectless conversation may carry its own files; project folders
  // keep following MEP-1018 alone. Old apps never send carryFiles.
  const carriesFiles = body.carryFiles === true && !body.undo && !conversation.mexericaProjectId
  const carriesProjectChanges =
    Boolean(body.projectChanges?.length) && !body.undo && Boolean(conversation.mexericaProjectId)
  let staged: Awaited<ReturnType<typeof stageConversationMoveFiles>> | undefined
  let projectPackage: Awaited<ReturnType<typeof carryProjectChanges>> | undefined

  if (carriesFiles || carriesProjectChanges)
    await assertRuntimeFileImportSupported(conversation.teamId ?? '', userId, body.runtimeId)
  const moved = await moveConversationRuntime(conversation, body.runtimeId, userId, {
    workspace,
    whenIdle: body.whenIdle,
    undo: body.undo,
    ...(carriesFiles || carriesProjectChanges
      ? {
          beforeCommit: async () => {
            if (carriesFiles)
              staged = await stageConversationMoveFiles({
                teamId: conversation.teamId ?? '',
                userId,
                sessionId: conversation.sessionId,
                fromRuntimeId: conversation.runtimeId ?? '',
                toRuntimeId: body.runtimeId,
                sourceHomeEpoch: conversation.sessionHomeEpoch ?? 0,
              })
            if (carriesProjectChanges)
              projectPackage = await carryProjectChanges({
                conversation,
                userId,
                targetRuntimeId: body.runtimeId,
                selectedFiles: body.projectChanges ?? [],
              })
          },
        }
      : {}),
    by: {
      actorId: userId,
      via: 'runtime_move',
      client: requestClient((name) => c.req.header(name)),
    },
  }).catch(async (error: unknown) => {
    if (staged) await abandonConversationFileMove(staged.moveId)
    throw error
  })
  const files = staged ? await beginConversationFileImport(staged.moveId) : undefined
  const by = { actorUserId: userId, via: 'conversation_move' as const }

  if (
    gap?.computer &&
    !(await addTeamUse(gap.computer, conversation.teamId ?? '', gap.needing, by))
  )
    throw new AppError(404, 'device_not_found', 'Device is not available')

  return c.json({
    ...moved,
    ...(files ? { files } : {}),
    ...(projectPackage ? { projectPackage } : {}),
  })
})

agent.get('/conversations/:sessionId/runtime-move/files', async (c) => {
  const { conversation, userId } = await ownedConversation(c)

  assertMoveOwner(conversation, userId)
  const record = await latestConversationFileMove(
    conversation.teamId ?? '',
    userId,
    conversation.sessionId,
  )

  if (!record) throw new AppError(404, 'not_found', 'File move not found')

  return c.json(conversationFileMoveView(record))
})

agent.post('/conversations/:sessionId/runtime-move/files/retry', async (c) => {
  const { conversation, userId } = await ownedConversation(c)

  assertMoveOwner(conversation, userId)
  const record = await retryConversationFileMove(
    conversation.teamId ?? '',
    userId,
    conversation.sessionId,
  )

  if (!record) throw new AppError(404, 'not_found', 'File move not found')
  if (record.status === 'importing') kickConversationFileImport(record._id)

  return c.json(conversationFileMoveView(record))
})
