// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// File-transfer routes. Mounted twice with the same handlers:
//   - team-scoped (Desktop):  /teams/:teamId/file-transfers
//   - agent-scoped (sandbox): /agent-sessions/:sid/teams/:teamId/file-transfers
//
// The agent mount injects `transferSessionId` so groups created from a turn
// are scoped to that conversation; the team mount leaves it undefined.

import { Hono } from 'hono'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import {
  confirmDelivery,
  createTransfer,
  finalizeTransfer,
  getTransferGroup,
  listTransferGroups,
  resolveDownloads,
} from '@/lib/file-transfer/service'
import { getTeamMembership } from '@/lib/identity'
import {
  ANSWER_FILE_PREFIX,
  canAttachAnswers,
  privateAnswerConversation,
  questionsOf,
} from '@/mexerica/decision-answer-files/scope'
import { fromSignedInApp } from '@/mexerica/owner-typed'
import { copiedItemIdsOf } from '@/mexerica/bot-storage/copied'
import { reservedRootOf } from '@/mexerica/reserved-bots/boundary'
import { reservedObserver } from '@/mexerica/reserved-bots/caller'
import { missingParts } from '@/mexerica/resumable-upload/parts'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireTeamMember } from '@/middleware/auth'

import type { TransferScope } from '@/lib/file-transfer/service'
import type { AuthVariables, TeamAuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

export type FileTransferVariables = TeamAuthVariables & {
  // Set by the agent-session mount; undefined for team-level (Desktop) calls.
  transferSessionId?: string
  // The runtime the session credential was authenticated against (AgentRef.runtimeId),
  // forwarded by the mount without any lookup of its own (MEP-392).
  transferRuntimeId?: string
}

const fileIntentSchema = z.object({
  fileName: z.string().trim().min(1).max(512),
  relPath: z.string().trim().min(1).max(1024).optional(),
  size: z.number().int().positive(),
  contentType: z.string().trim().min(1).max(255).nullish(),
})

const createSchema = z
  .object({
    direction: z.enum(['upload', 'download']),
    label: z.string().trim().min(1).max(255).optional(),
    files: z.array(fileIntentSchema).min(1),
  })
  .strict()

export const fileTransfersRoutes = new Hono<{ Variables: FileTransferVariables }>()
fileTransfersRoutes.use('*', requireTeamMember())

function scopeOf(c: {
  get: <K extends keyof FileTransferVariables>(k: K) => FileTransferVariables[K]
}): TransferScope {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const userId = c.get('userId')
  const sessionId = c.get('transferSessionId')
  const runtimeId = c.get('transferRuntimeId')

  return {
    teamId,
    userId,
    ...(sessionId ? { sessionId } : {}),
    ...(runtimeId ? { runtimeId } : {}),
  }
}

// Create a transfer group + presigned PUT URLs (producer side).
fileTransfersRoutes.post('/', zv('json', createSchema), async (c) => {
  const { direction, files, label } = c.req.valid('json')
  const scope = scopeOf(c)
  const maker = reservedObserver(c)

  if (label?.startsWith(ANSWER_FILE_PREFIX)) {
    const parts = /^mexerica:answer:(\d+):([0-3]):(.{1,200})$/u.exec(label)
    const conversation =
      scope.sessionId && fromSignedInApp(c)
        ? await getReadableConversation(scope.sessionId, scope.userId, scope.teamId.toHexString())
        : undefined
    const request =
      parts &&
      conversation?.inputRequests?.find(
        (item) =>
          item.id === parts[3] &&
          item.status === 'open' &&
          (item.revision ?? 0) === Number(parts[1]),
      )

    if (
      direction !== 'upload' ||
      files.length !== 1 ||
      !request ||
      !conversation ||
      !privateAnswerConversation(conversation, scope.userId) ||
      !canAttachAnswers(request) ||
      !questionsOf(request)[Number(parts?.[2])] ||
      questionsOf(request)[Number(parts?.[2])]?.options?.length
    )
      throw new AppError(409, 'decision_not_answerable', 'This question cannot receive this file')
  }
  // Mexerica (MEP-1574): what an agent sends from inside a reserved Bot's boundary stays in it, even here.
  const kept = !scope.sessionId && maker && (await reservedRootOf(maker)) !== null
  const result = await createTransfer(
    kept ? { ...scope, sessionId: maker } : scope,
    direction,
    files,
    label,
  )

  return c.json(result, 201)
})

// List download groups for this scope (e.g. files an agent produced in the
// conversation). Must be declared before '/:groupId' so "downloads" isn't
// parsed as a group id.
fileTransfersRoutes.get('/downloads', async (c) => {
  const groups = await listTransferGroups(scopeOf(c), 'download')

  return c.json({ groups })
})

// Confirm produced objects exist; set per-file + group status.
fileTransfersRoutes.post('/:groupId/finalize', async (c) => {
  const result = await finalizeTransfer(scopeOf(c), c.req.param('groupId'))

  return c.json(result)
})

// What is left to send of one file, after a dropped connection (MEP-725).
fileTransfersRoutes.post('/:groupId/files/:itemId/parts', async (c) => {
  const { groupId, itemId } = c.req.param()

  return c.json(await missingParts(scopeOf(c), groupId, itemId))
})

// Group metadata + per-file status (no download URLs).
fileTransfersRoutes.get('/:groupId', async (c) => {
  const result = await getTransferGroup(scopeOf(c), c.req.param('groupId'))

  return c.json(result)
})

const deliveredBody = z
  .object({ itemIds: z.array(z.string().min(1).max(64)).max(200).optional() })
  .strict()

// Confirm the consumer received the named files; deletes their temporary objects (MEP-392).
// Only the named items are confirmed; without itemIds nothing is confirmed.
fileTransfersRoutes.post('/:groupId/delivered', zv('json', deliveredBody), async (c) => {
  const { itemIds } = c.req.valid('json')
  const result = await confirmDelivery(scopeOf(c), c.req.param('groupId'), itemIds ?? [], {
    copiedItemIds: copiedItemIdsOf,
  })

  return c.json(result)
})

// Presigned GET URLs for every ready file (consumer side).
fileTransfersRoutes.get('/:groupId/download', async (c) => {
  const result = await resolveDownloads(scopeOf(c), c.req.param('groupId'))

  return c.json(result)
})

// A conversation's file cards for anyone who may read it (#6237). Mounted on
// the agent-session router ahead of its owner gate, which guards the credential
// routes: this returns metadata only, for a conversation the caller can already
// open. Runtime and panel tokens keep the owner path.
export const readerDownloads: MiddlewareHandler<{
  Variables: AuthVariables & { agent?: unknown; previewConversationOwnerUserId?: string }
}> = async (c, next) => {
  if (c.get('agent') || c.get('previewConversationOwnerUserId')) return next()
  const userId = c.get('userId')
  const teamId = parseObjectId(c.req.param('teamId') ?? '', 'teamId')
  const sessionId = c.req.param('sessionId') ?? ''

  if (!(await getTeamMembership(userId, teamId.toHexString()))) {
    throw new AppError(403, 'forbidden', 'You are not a member of this team')
  }
  if (!(await getReadableConversation(sessionId, userId, teamId.toHexString()))) {
    throw new AppError(403, 'forbidden', 'Session not found or not readable by caller')
  }

  return c.json({ groups: await listTransferGroups({ teamId, userId, sessionId }, 'download') })
}
