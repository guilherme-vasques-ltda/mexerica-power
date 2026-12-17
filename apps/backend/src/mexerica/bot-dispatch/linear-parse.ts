import { z } from 'zod'

import { extractBotTargets, isLinearBotOrLoop } from './parser'

import type { BotDispatchTarget } from './parser'

const linearActorSchema = z.object({
  id: z.string().optional(),
  type: z.string().optional(),
  name: z.string().optional(),
  email: z.string().optional(),
  isBot: z.boolean().optional(),
})
const linearLabelSchema = z.object({ id: z.string().optional(), name: z.string() })
const linearStateSchema = z.object({ name: z.string(), type: z.string().optional() })
const linearIssueDataSchema = z.object({
  id: z.string().uuid(),
  teamId: z.string().optional(),
  identifier: z.string().optional(),
  title: z.string().default(''),
  description: z.string().nullable().optional(),
  url: z.string().optional(),
  updatedAt: z.string().optional(),
  creatorId: z.string().optional(),
  botActor: z.unknown().optional(),
  state: linearStateSchema.optional(),
  labels: z.array(linearLabelSchema).optional(),
  labelIds: z.array(z.string()).optional(),
})
const linearUserSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  isMe: z.boolean().optional(),
})
const linearCommentIssueSchema = z.object({
  id: z.string().uuid().optional(),
  teamId: z.string().optional(),
  identifier: z.string().optional(),
  title: z.string().optional(),
  url: z.string().optional(),
  state: linearStateSchema.optional(),
})
const linearCommentDataSchema = z.object({
  id: z.string().uuid(),
  body: z.string().default(''),
  issueId: z.string().uuid().optional(),
  url: z.string().optional(),
  userId: z.string().optional(),
  botActor: z.unknown().optional(),
  user: linearUserSchema.optional(),
  issue: linearCommentIssueSchema.optional(),
})
const linearUpdatedFromSchema = z.object({
  labelIds: z.array(z.string()).optional(),
  labels: z.array(z.union([z.string(), linearLabelSchema])).optional(),
})
const linearEnvelopeSchema = z.object({
  type: z.enum(['Issue', 'Comment']),
  action: z.enum(['create', 'update']),
  organizationId: z.string().min(1),
  webhookId: z.string().optional(),
  webhookTimestamp: z.number().optional(),
  url: z.string().optional(),
  actor: linearActorSchema.optional(),
  updatedFrom: linearUpdatedFromSchema.optional(),
  data: z.unknown(),
})

type LinearEnvelope = z.infer<typeof linearEnvelopeSchema>

export type ParsedLinearDispatchEvent = {
  type: 'Issue' | 'Comment'
  action: 'create' | 'update'
  organizationId: string
  deliveryId: string
  actorId: string
  linearTeamId?: string
  commentId?: string
  issueId: string
  issueIdentifier?: string
  issueTitle?: string
  issueUrl?: string
  issueStateName?: string
  issueStateType?: string
  authorLabel: string
  targets: BotDispatchTarget[]
  externalDetails: string
}

function newlyAddedLinearLabels(
  currentLabels: readonly z.infer<typeof linearLabelSchema>[],
  updatedFrom: z.infer<typeof linearUpdatedFromSchema> | undefined,
): string[] {
  if (!updatedFrom) return []
  if (Array.isArray(updatedFrom.labelIds)) {
    const previousIds = new Set(updatedFrom.labelIds)

    return currentLabels
      .filter((label) => Boolean(label.id) && !previousIds.has(label.id ?? ''))
      .map((label) => label.name)
  }
  if (Array.isArray(updatedFrom.labels)) {
    const previousNames = new Set(
      updatedFrom.labels.map((item) => (typeof item === 'string' ? item : item.name).toLowerCase()),
    )

    return currentLabels
      .filter((label) => !previousNames.has(label.name.toLowerCase()))
      .map((label) => label.name)
  }

  return []
}

function linearAuthorLabel(
  actor: z.infer<typeof linearActorSchema> | undefined,
  user: { id?: string; name?: string } | undefined,
  fallbackId?: string,
): string {
  return (
    actor?.name ?? user?.name ?? actor?.email ?? actor?.id ?? user?.id ?? fallbackId ?? 'Linear'
  )
}

const formatIssueHeading = (identifier: string | undefined, title: string): string =>
  (identifier ? `Issue: ${identifier} ${title}` : `Issue: ${title}`).trim()

function buildLinearDeliveryId(args: {
  deliveryHeader: string
  webhookId?: string
  type: 'Issue' | 'Comment'
  action: 'create' | 'update'
  entityId: string
  updatedAt?: string
  webhookTimestamp?: number
}): string {
  const header = args.deliveryHeader.trim()
  const webhook = args.webhookId?.trim() ?? ''
  const prefix = header || webhook || 'linear'

  if (args.type === 'Comment') return `${prefix}:comment:${args.entityId}:${args.action}`
  if (args.action === 'create') return `${prefix}:issue:${args.entityId}:create`
  const stamp = args.updatedAt ?? (args.webhookTimestamp ? String(args.webhookTimestamp) : '')

  return `${prefix}:issue:${args.entityId}:update:${stamp}`
}

function extractIssueTargetsAndDetails(
  envelope: LinearEnvelope,
  issue: z.infer<typeof linearIssueDataSchema>,
) {
  const addedLabels =
    envelope.action === 'update'
      ? newlyAddedLinearLabels(issue.labels ?? [], envelope.updatedFrom)
      : (issue.labels?.map((label) => label.name) ?? [])
  const targets =
    envelope.action === 'update'
      ? extractBotTargets({ labels: addedLabels })
      : extractBotTargets({ texts: [issue.title, issue.description], labels: addedLabels })
  const parts = [formatIssueHeading(issue.identifier, issue.title)]

  if (addedLabels.length) parts.push(`Labels: ${addedLabels.join(', ')}`)
  if (issue.description) parts.push(`Description:\n${issue.description}`)

  return { targets, externalDetails: parts.join('\n\n') }
}

function parseLinearIssueEvent(
  envelope: LinearEnvelope,
  deliveryHeader: string,
): ParsedLinearDispatchEvent | null {
  const issueParsed = linearIssueDataSchema.safeParse(envelope.data)
  const actorId = envelope.actor?.id?.trim()

  if (!issueParsed.success || !actorId) return null
  const issue = issueParsed.data
  const loopCheck = isLinearBotOrLoop({
    actor: envelope.actor,
    botActor: issue.botActor,
    userId: issue.creatorId,
    body: envelope.action === 'create' ? issue.description : null,
  })

  if (loopCheck) return null
  const { targets, externalDetails } = extractIssueTargetsAndDetails(envelope, issue)

  if (!targets.length) return null

  return {
    type: 'Issue',
    action: envelope.action,
    organizationId: envelope.organizationId,
    deliveryId: buildLinearDeliveryId({
      deliveryHeader,
      webhookId: envelope.webhookId,
      type: 'Issue',
      action: envelope.action,
      entityId: issue.id,
      updatedAt: issue.updatedAt,
      webhookTimestamp: envelope.webhookTimestamp,
    }),
    actorId,
    ...(issue.teamId ? { linearTeamId: issue.teamId } : {}),
    issueId: issue.id,
    issueIdentifier: issue.identifier,
    issueTitle: issue.title,
    issueUrl: issue.url ?? envelope.url,
    issueStateName: issue.state?.name,
    issueStateType: issue.state?.type,
    authorLabel: linearAuthorLabel(envelope.actor, undefined, issue.creatorId),
    targets,
    externalDetails,
  }
}

function extractCommentIssueMeta(
  comment: z.infer<typeof linearCommentDataSchema>,
  fallbackUrl: string | undefined,
) {
  const issue = comment.issue
  const issueLine = issue?.title ? [formatIssueHeading(issue.identifier, issue.title)] : []

  return {
    ...(issue?.teamId ? { linearTeamId: issue.teamId } : {}),
    issueIdentifier: issue?.identifier,
    issueTitle: issue?.title,
    issueUrl: issue?.url ?? comment.url ?? fallbackUrl,
    issueStateName: issue?.state?.name,
    issueStateType: issue?.state?.type,
    externalDetails: [...issueLine, `Comment:\n${comment.body}`].join('\n\n'),
  }
}

function parseLinearCommentEvent(
  envelope: LinearEnvelope,
  deliveryHeader: string,
): ParsedLinearDispatchEvent | null {
  if (envelope.action !== 'create') return null
  const commentParsed = linearCommentDataSchema.safeParse(envelope.data)

  if (!commentParsed.success) return null
  const comment = commentParsed.data
  const issueId = comment.issueId ?? comment.issue?.id

  const actorId = envelope.actor?.id?.trim()

  if (!issueId || !actorId) return null
  if (
    isLinearBotOrLoop({
      actor: envelope.actor,
      botActor: comment.botActor,
      user: comment.user,
      userId: comment.userId,
      body: comment.body,
    })
  ) {
    return null
  }
  const targets = extractBotTargets({ texts: [comment.body] })

  if (!targets.length) return null

  return {
    type: 'Comment',
    action: 'create',
    organizationId: envelope.organizationId,
    deliveryId: buildLinearDeliveryId({
      deliveryHeader,
      webhookId: envelope.webhookId,
      type: 'Comment',
      action: 'create',
      entityId: comment.id,
      webhookTimestamp: envelope.webhookTimestamp,
    }),
    actorId,
    commentId: comment.id,
    issueId,
    authorLabel: linearAuthorLabel(envelope.actor, comment.user, comment.userId),
    targets,
    ...extractCommentIssueMeta(comment, envelope.url),
  }
}

export function parseLinearDispatchEvent(
  payload: unknown,
  deliveryHeader = '',
): ParsedLinearDispatchEvent | null {
  const envelope = linearEnvelopeSchema.safeParse(payload)

  if (!envelope.success) return null
  if (envelope.data.type === 'Issue') {
    return parseLinearIssueEvent(envelope.data, deliveryHeader)
  }

  return parseLinearCommentEvent(envelope.data, deliveryHeader)
}
